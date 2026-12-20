// A table is the boundary between a database and the query engine.
// The adapter reports what committed, never which screens to refresh.
//
//   local transaction ─┐
//                      ├─> committed rows -> filter + order -> live snapshot
//   applied peer page ─┘
//
// Define one table per local source. Like a database index, a query needs
// a stable primary key to distinguish two rows with equal sort values.
import type { LiveQuery } from "./types.ts";
import { changed, inputName, type Input } from "./inputs.ts";
import { maintain } from "./maintain.ts";

type Columns<R, V> = { [K in keyof R]-?: R[K] extends V ? K : never }[keyof R] & string;
type Ordered<R> = Columns<R, string> | Columns<R, number>;
type Column<R> = Ordered<R> | Columns<R, boolean>;
type Operator = "=" | "!=" | "<" | "<=" | ">" | ">=";
type Filter<R> = readonly [Column<R>, Operator, R[keyof R]];
type Order<R> = readonly [Column<R>, "asc" | "desc"];

export type RowChange<R> = { before: R; after?: R } | { before?: undefined; after: R };

export interface TableSource<R> {
  /** Unique within a client. Rows and their scalar fields must be immutable. */
  name: string;
  /** Column that uniquely identifies each row. */
  primaryKey: Ordered<R>;
  /** Opt into the client-wide row feed. Validate the native projection
   * before mixing it into a snapshot that may contain more columns. */
  isRow?: (value: unknown) => value is R;
  /** Additional inputs of a computed native table. Its own name is implicit. */
  observes?: readonly Input[];
  /** Keep refreshing this query after its last subscriber leaves. */
  refreshWhenInactive?: boolean;
  /** Reads the current local snapshot. */
  read(signal: AbortSignal): readonly R[] | Promise<readonly R[]>;
  /** Emit ordered, committed batches only. Omit the batch to request a fresh snapshot. */
  subscribe?(listener: (changes?: readonly RowChange<R>[]) => void): () => void;
}

export interface TableQuery<R> extends LiveQuery<readonly R[]> {
  /** Restricts the query to matching rows. */
  where<K extends Column<R>>(
    field: K,
    op: NoInfer<K> extends Ordered<R> ? Operator : "=" | "!=",
    value: NoInfer<R[K]>,
  ): TableQuery<R>;
  /** Changes the ordering of the result rows. */
  orderBy(field: Column<R>, direction?: "asc" | "desc"): TableQuery<R>;
  /** Caps the number of rows returned. */
  limit(count: number): TableQuery<R>;
}

function matches<T>(a: T, op: Operator, b: T) {
  switch (op) {
    case "=":
      return a === b;
    case "!=":
      return a !== b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    case ">=":
      return a >= b;
  }
}

export function defineTable<R extends object>(source: TableSource<R>): TableQuery<R> {
  function build(filters: Filter<R>[], order: Order<R>[], limit?: number): TableQuery<R> {
    const accepts = (row: R) => filters.every(([key, op, value]) => matches(row[key], op, value));
    // Always break ties the same way. Otherwise a row inserted by a peer
    // could occupy a different slot after the next cold start.
    const sort: (readonly [keyof R, "asc" | "desc"])[] = [...order, [source.primaryKey, "asc"]];
    function compare(a: R, b: R) {
      for (const [key, direction] of sort) {
        if (a[key] === b[key]) continue;
        const sign = a[key] < b[key] ? -1 : 1;
        return direction === "asc" ? sign : -sign;
      }
      return 0;
    }
    return {
      key: JSON.stringify({ table: source.name, filters, order, limit }),
      dependencies: [source.name, ...(source.observes ?? []).map(inputName)],
      refreshWhenInactive: source.refreshWhenInactive,
      async load(signal) {
        const rows = await source.read(signal);
        const result = filters.length ? rows.filter(accepts) : rows.slice();
        result.sort(compare);
        if (limit && result.length > limit) result.length = limit;
        return result;
      },
      projectRows(rows, tables, batch) {
        const changes = batch[source.name];
        const valid = source.isRow;
        // Another dependency may have changed the result independently.
        // Never project half a transaction or a partial native row.
        if (source.observes?.some((input) => changed(input, tables, batch))) return undefined;
        if (!tables.includes(source.name)) return rows;
        if (!valid || !Array.isArray(changes) || !changes.length) return undefined;
        const complete = changes.every(
          (change): change is RowChange<R> =>
            (change.before !== undefined || change.after !== undefined) &&
            (change.before === undefined || valid(change.before)) &&
            (change.after === undefined || valid(change.after)),
        );
        return complete ? maintain(rows, changes, accepts, compare, limit) : undefined;
      },
      observe: source.subscribe
        ? (commit) =>
            source.subscribe!((changes) =>
              commit(changes && ((rows) => maintain(rows, changes, accepts, compare, limit))),
            )
        : undefined,
      where(field, op, value) {
        // JSON would otherwise give Infinity and NaN the same cache key.
        if (typeof value === "number" && !Number.isFinite(value))
          throw Error("Expected a finite number.");
        return build([...filters, [field, op, value]], order, limit);
      },
      orderBy(field, direction = "asc") {
        return build(filters, [...order, [field, direction]], limit);
      },
      limit(count) {
        if (!Number.isSafeInteger(count) || count < 1) throw Error("Expected a positive limit.");
        return build(filters, order, count);
      },
    };
  }
  return build([], []);
}
