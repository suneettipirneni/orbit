import type { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "@orbit/anki.js";
import {
  cardKey,
  changeLabel,
  historyPageSize,
  reference,
  type ChangeHistory,
  type CardRef,
  type Comparison,
  type TimeRow,
} from "@orbit/contracts";
import { unpack, type StoredChange, type TimelineEvent } from "./timeline-log.ts";
import { changeFilter } from "./change-filter.ts";
import { absent } from "./timeline-snapshot.ts";

export type TimelineCard = { id: number; title: string; deck: string };
export type ResolveCards = (refs: CardRef[]) => (TimelineCard | null | undefined)[];
export const retention = 30 * 86400000;

/** Scope and page the same chronological log for both drill-downs and net changes. */
export function timelineQueries(
  core: CoreCollection,
  storage: () => DatabaseSync,
  resolve: ResolveCards,
  readSet: (id: string) => CardRef[],
  check: (id: string) => void,
  purge: () => void,
) {
  // Match current members across their full history, plus this set's own edits
  // (including removals). Never attribute a different set's edits to this one.
  function scope(setId?: string) {
    if (setId === undefined) return { where: "1", params: [] };
    if (typeof setId !== "string") throw Error("This study set is no longer available.");
    return {
      where: `((ord=-2 AND guid=?) OR field=? OR
      (ord>=0 AND field NOT LIKE 'Membership · %' AND (guid,ord) IN
        (SELECT value->>'note_guid',value->>'card_ord' FROM json_each(?))))`,
      params: [setId, "Membership · " + setId, JSON.stringify(readSet(setId))],
    };
  }
  const pageSize = 60;
  function checkWindow({ collectionId, from, to, page }: ChangeHistory | Comparison) {
    check(collectionId);
    if (
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from > to ||
      to - from > retention ||
      !Number.isSafeInteger(page) ||
      page < 0 ||
      !Number.isSafeInteger(page * pageSize)
    )
      throw Error("Choose a valid range within the last 30 days.");
    purge();
  }
  function changeHistory(input: ChangeHistory) {
    checkWindow(input);
    const { ref, field, from, to, page } = input;
    if (
      typeof ref?.note_guid !== "string" ||
      !Number.isSafeInteger(ref.card_ord) ||
      (field !== undefined && typeof field !== "string")
    )
      throw Error("Choose a valid change.");
    // Net filters apply to the endpoints only. Keep intermediate reversals and
    // edits that don't match the search, within the same time and set scope.
    const { where, params } = scope(input.setId);
    const rows = storage()
      .prepare(`SELECT time,field,payload,origin
        FROM timeline_log WHERE guid=? AND ord=? AND time BETWEEN ? AND ? AND ${where}
        ${field === undefined ? "" : "AND field=?"}
        ORDER BY time,seq LIMIT ? OFFSET ?`)
      .all(
        ref.note_guid,
        ref.card_ord,
        from,
        to,
        ...params,
        ...(field === undefined ? [] : [field]),
        historyPageSize,
        page * historyPageSize,
      ) as unknown as StoredChange[];
    return rows.map(({ payload, ...event }) => {
      const [before, after] = unpack(payload);
      return { ...event, before, after };
    });
  }
  function compareTime(input: Comparison) {
    checkWindow(input);
    const { from, to, mode, query, category, page } = input;
    if (
      typeof query !== "string" ||
      typeof category !== "string" ||
      (mode !== "changes" && mode !== "events")
    )
      throw Error("Choose a valid comparison.");
    const { where, params } = scope(input.setId);
    const match = input.condition === undefined ? undefined : changeFilter(core, input.condition);
    const changes = storage()
      .prepare(`SELECT time,guid AS note_guid,ord AS card_ord,field,payload,origin
      FROM timeline_log WHERE time BETWEEN ? AND ? AND ${where} ORDER BY time,seq`)
      .iterate(from, to, ...params) as unknown as Iterable<CardRef & StoredChange>;
    const events: TimelineEvent[] = [];
    let eventCount = 0;
    const refs = new Map<string, CardRef & { count: number }>();
    const diffs = new Map<string, TimelineEvent & { steps: number }>();
    for (const { payload, ...event } of changes) {
      const [before, after] = unpack(payload);
      const row = { ...event, before, after };
      eventCount++;
      if (mode === "events") events.push(row);
      const key = cardKey(row);
      if (row.card_ord >= 0) {
        const ref = refs.get(key);
        if (ref) ref.count++;
        else refs.set(key, { ...reference(row), count: 1 });
      }
      const field = key + row.field;
      const previous = diffs.get(field);
      diffs.set(field, {
        ...row,
        before: previous?.before ?? row.before,
        steps: (previous?.steps ?? 0) + 1,
      });
    }
    const net = [...diffs.values()]
      .filter((r) => {
        const lifecycle = diffs.get(cardKey(r) + "Card");
        if (lifecycle?.before === absent && lifecycle.after === absent) return false;
        return r.before !== r.after;
      })
      .sort((a, b) => a.time - b.time);
    const rows = (mode === "changes" ? net : events).reverse();
    const cards = resolve([...refs.values()]);
    const found = new Map([...refs.keys()].map((key, i) => [key, cards[i]]));
    const term = query.trim().toLowerCase();
    const counts: Record<string, number> = { All: 0 };
    const ids = new Set<number>(),
      results: TimeRow[] = [];
    let total = 0;
    for (const event of rows) {
      const key = cardKey(event);
      const card = found.get(key);
      const { time, field, before, after, origin } = event;
      const title =
        card?.title ||
        (field === "Card" || event.card_ord < 0
          ? after === absent
            ? before
            : after
          : "Card " + (event.card_ord + 1));
      const deck =
        event.card_ord < 0
          ? event.card_ord === -1
            ? "Deck"
            : "Study set"
          : card?.deck || (card === null ? "Multiple matches" : "Unavailable");
      const label = changeLabel(event);
      const steps = "steps" in event ? Number(event.steps) : 1;
      if (match && !match(event, label, steps, card?.id)) continue;
      if (
        term &&
        ![title, deck, before, after, origin, label].some((s) => s.toLowerCase().includes(term))
      )
        continue;
      counts.All++;
      counts[label] = (counts[label] ?? 0) + 1;
      if (category !== "All" && label !== category) continue;
      if (card) ids.add(card.id);
      if (Math.floor(total / pageSize) === page)
        results.push({
          ref: reference(event),
          cardSteps: refs.get(key)?.count ?? 0,
          time,
          field,
          before,
          after,
          origin,
          title,
          deck,
          id: card?.id,
          steps,
        });
      total++;
    }
    return {
      events: eventCount,
      changes: net.length,
      rows: results,
      counts,
      ids: [...ids],
      total,
      pageSize,
    };
  }
  return { scope, compareTime, changeHistory };
}
