import type { FieldDefinition, SchemaField } from "@orbit/contracts";
export interface Row extends SchemaField {
  /** Stable key used to match this entry across updates. */
  key: number;
}
export function initialDraft(def: FieldDefinition) {
  return {
    name: def.name,
    rows: def.fields.map((f, key) => ({ ...f, key })),
    selected: 0,
    sort: def.sortIndex,
    next: -1,

    error: "",
    confirm: undefined as "remove" | "close" | number | undefined,
    renaming: false,
  };
}
type State = ReturnType<typeof initialDraft>;
type Action =
  | {
      type: "patch";
      patch: Partial<Pick<State, "name" | "selected" | "sort" | "error" | "confirm" | "renaming">>;
    }
  | { type: "update"; patch: Partial<SchemaField> }
  | { type: "add"; defaults: FieldDefinition["defaults"] }
  | { type: "move"; from: number; to: number }
  | { type: "remove" };
export function reduceDraft(s: State, a: Action): State {
  switch (a.type) {
    case "patch":
      return { ...s, ...a.patch };
    case "update":
      return {
        ...s,
        error: "",
        rows: s.rows.map((r) => (r.key === s.selected ? { ...r, ...a.patch } : r)),
      };
    case "add": {
      let n = 1;
      while (s.rows.some((r) => r.name.toLowerCase() === "field " + n)) n++;
      return {
        ...s,
        rows: [
          ...s.rows,
          { ...a.defaults, name: "Field " + n, source: null, required: false, key: s.next },
        ],
        selected: s.next,
        next: s.next - 1,
        error: "",
      };
    }
    case "remove": {
      const index = s.rows.findIndex((r) => r.key === s.selected);
      if (s.rows.length < 2 || s.rows[index].required) return s;
      const rows = s.rows.filter((r) => r.key !== s.selected);
      return {
        ...s,
        rows,
        selected: rows[Math.min(index, rows.length - 1)].key,
        sort: s.sort === s.selected ? rows[0].key : s.sort,
        error: "",
      };
    }
    case "move": {
      if (
        a.to < 0 ||
        a.to >= s.rows.length ||
        a.from < 0 ||
        a.from >= s.rows.length ||
        a.from === a.to
      )
        return s;
      const rows = s.rows.slice();
      const [row] = rows.splice(a.from, 1);
      rows.splice(a.to, 0, row);
      return { ...s, rows, selected: row.key };
    }
  }
}
