import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "@orbit/anki-core";
import {
  cardKey,
  changeLabel,
  historyPageSize,
  reference,
  type ChangeHistory,
  type CardRef,
  type CardChange,
  type ChangeField,
  type Comparison,
  type SetSummary,
  type TimeRow,
} from "@orbit/contracts";
import { appendEvents, unpack, type StoredChange } from "./timeline-log.ts";
import { changeFilter } from "./change-filter.ts";
import { undoStatus } from "./editor/tickets.ts";
import { studyTiming } from "./library.ts";

type Event = CardRef & CardChange;
type Values = Partial<Record<ChangeField, string>>;
type Snapshot = Map<string, { ref: CardRef; values: Values; name: string }>;
const absent = "∅";
function excerpt(value: string) {
  if (value.length <= 320) return value;
  return (
    value.slice(0, 310) + "… [" + createHash("sha256").update(value).digest("hex").slice(0, 8) + "]"
  );
}
function deckSnapshot(core: CoreCollection) {
  const rows: Snapshot = new Map();
  for (const [id, path] of core.query("SELECT id,name FROM decks")) {
    const ref = { note_guid: String(id), card_ord: -1 };
    const name = String(path).replaceAll("\x1f", " › ");
    rows.set(cardKey(ref), { ref, name, values: { "Deck name": name } });
  }
  return rows;
}
type Card = { id: number; title: string; deck: string };
const retention = 30 * 86400000;
const flags = ["None", "Red", "Orange", "Green", "Blue", "Pink", "Turquoise", "Purple"];
const state = (queue: number) => (queue === -1 ? "Suspended" : queue < 0 ? "Buried" : "Active");

export { prepareTimeline } from "./timeline-log.ts";
// State and flag batches can cover an entire deck. Read only the changed column
// and identity, keeping note text and tag lists out of these snapshots.
function snapshot(core: CoreCollection, ids: unknown[], notes: boolean, method: string) {
  const cards: Snapshot = new Map();
  if (!ids.length) return cards;
  if (
    ["SetFlag", "RestoreBuriedAndSuspendedCards", "BuryOrSuspendCards", "ApplyStudySet"].includes(
      method,
    )
  ) {
    const flag = method === "SetFlag";
    for (const [id, guid, ord, value] of core.query(
      `SELECT c.id,n.guid,c.ord,${flag ? "c.flags & 7" : "c.queue"} FROM cards c JOIN notes n ON n.id=c.nid
        WHERE c.id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(ids)],
    )) {
      const ref = { note_guid: String(guid), card_ord: Number(ord) };
      cards.set(String(id), {
        ref,
        values: flag ? { Flag: flags[Number(value)] } : { State: state(Number(value)) },
        name: "",
      });
    }
    return cards;
  }
  for (const [
    id,
    guid,
    ord,
    queue,
    flag,
    deck,
    tags,
    due,
    ivl,
    reps,
    type,
    sort,
    fields,
    noteType,
    names,
    lapses,
  ] of core.query(
    `SELECT c.id,n.guid,c.ord,c.queue,c.flags & 7,d.name,n.tags,
        CASE WHEN c.odid THEN c.odue ELSE c.due END,c.ivl,c.reps,c.type,substr(n.sfld,1,180),${notes ? `n.flds,(select name from notetypes where id=n.mid),(SELECT json_group_array(name) FROM (SELECT name FROM fields WHERE ntid=n.mid ORDER BY ord))` : "NULL,NULL,NULL"},c.lapses
       FROM cards c JOIN notes n ON n.id=c.nid LEFT JOIN decks d ON d.id=coalesce(nullif(c.odid,0),c.did)
       WHERE ${notes ? "c.nid" : "c.id"} IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(ids)],
  )) {
    const schedule =
      Number(type) === 0
        ? "Position " + due
        : (Number(due) > 1e9 ? new Date(Number(due) * 1000).toLocaleString() : "Day " + due) +
          " · " +
          ivl +
          "d";
    const ref = { note_guid: String(guid), card_ord: Number(ord) };
    const values: Values = {
      State: state(Number(queue)),
      Flag: flags[Number(flag)],
      Deck: String(deck ?? "").replaceAll("\x1f", " › "),
      Tags: String(tags).trim().split(/\s+/).sort().join(" ") || "None",
      Schedule: schedule,
      Reviews: String(reps),
      Lapses: String(lapses),
    };
    if (notes) {
      values["Note type"] = String(noteType);
      const labels: string[] = JSON.parse(String(names));
      String(fields)
        .split("\x1f")
        .forEach((value, i) => {
          values[`Field · ${labels[i] ?? i + 1}`] = excerpt(value);
        });
    }
    cards.set(cardKey(ref), { ref, values, name: String(sort) || "Card " + id });
  }
  return cards;
}

function targets(method: string, input: Record<string, unknown>) {
  switch (method) {
    case "RemoveCards":
    case "SetFlag":
    case "SetDeck":
    case "BuryOrSuspendCards":
    case "ScheduleCardsAsNew":
    case "GradeNow":
    case "SetDueDate":
    case "SortCards":
      return input.cardIds;
    case "RestoreBuriedAndSuspendedCards":
      return input.cids;
    case "OrbitAnswerCard":
    case "AnswerCard":
      return [input.cardId];
    case "AddNote":
    case "AddDeck":
    case "RemoveDecks":
    case "RenameDeck":
    case "ReparentDecks":
    case "AddOrUpdateFilteredDeck":
      return [];
    case "FindAndReplace":
      return input.nids;
    case "ChangeNotetype":
    case "RemoveNotes":
    case "AddNoteTags":
    case "RemoveNoteTags":
    case "FindAndReplaceTag":
      return input.noteIds;
    case "UpdateNotes":
      return (input.notes as { id: string }[]).map((note) => note.id);
  }
}

export function timeMachine(
  core: CoreCollection,
  storage: () => DatabaseSync,
  collectionId: string,
  resolve: (refs: CardRef[]) => (Card | null | undefined)[],
  listSets: () => SetSummary[],
  readSet: (id: string) => CardRef[],
) {
  let warning: string | undefined;
  function purge() {
    storage()
      .prepare("DELETE FROM timeline WHERE time < ?")
      .run(Date.now() - retention);
  }
  // Recording is best effort. Never retry or report a failed card edit because local history failed.
  function record<T>(work: () => T) {
    try {
      return work();
    } catch {
      warning =
        "Some changes could not be recorded. Check the free space and permissions for this profile.";
    }
  }
  function append(events: Event[], step: number | null) {
    if (!events.length) return;
    purge();
    appendEvents(storage(), events, step);
  }
  function track<T>(
    ids: unknown[],
    notes: boolean,
    origin: CardChange["origin"],
    work: () => T,
    method = "ApplyStudySet",
  ) {
    const decks = [
      "AddDeck",
      "RenameDeck",
      "RemoveDecks",
      "ReparentDecks",
      "AddOrUpdateFilteredDeck",
    ].includes(method);
    const read = () => (decks ? deckSnapshot(core) : snapshot(core, ids, notes, method));
    const before = record(read);
    const result = work();
    if (before)
      record(() => {
        if (method === "AddNote") ids = [(result as { noteId: string }).noteId];
        const time = Date.now();
        const events: Event[] = [];
        const after = read();
        for (const key of new Set([...before.keys(), ...after.keys()])) {
          const old = before.get(key),
            card = after.get(key);
          const ref = (old ?? card)!.ref;
          if (!old || !card) {
            events.push({
              ...ref,
              field: decks ? "Deck name" : "Card",
              before: old?.name ?? absent,
              after: card?.name ?? absent,
              time,
              origin,
            });
            continue;
          }
          for (const field of new Set([
            ...Object.keys(old.values),
            ...Object.keys(card.values),
          ]) as Set<ChangeField>) {
            const prior = old.values[field] ?? absent,
              next = card.values[field] ?? absent;
            if (prior !== next)
              events.push({ ...ref, field, before: prior, after: next, time, origin });
          }
        }
        append(events, undoStatus(core).lastStep);
      });
    return result;
  }
  function membership(
    id: string,
    oldName: string,
    oldRefs: CardRef[],
    name: string,
    refs: CardRef[],
  ) {
    record(() => {
      const time = Date.now(),
        origin = "Study set" as const;
      const events: Event[] = [];
      if (oldName !== name)
        events.push({
          time,
          origin,
          note_guid: id,
          card_ord: -2,
          field: "Set name",
          before: oldName || absent,
          after: name || absent,
        });
      const old = new Map(oldRefs.map((ref) => [cardKey(ref), ref]));
      const next = new Map(refs.map((ref) => [cardKey(ref), ref]));
      for (const key of new Set([...old.keys(), ...next.keys()])) {
        if (old.has(key) === next.has(key)) continue;
        events.push({
          ...(old.get(key) ?? next.get(key))!,
          time,
          origin,
          field: `Membership · ${id}`,
          before: old.has(key) ? oldName : absent,
          after: next.has(key) ? name : absent,
        });
      }
      append(events, null);
    });
  }
  // Anki returns the counter of the operation it reversed. Link the inverse to its
  // own counter so repeated undo/redo remains a chronological sequence.
  function tracked(origin: "Browser" | "Study" | "Editor"): CoreCollection {
    return {
      ...core,
      invoke<T>(rpc: string, args: object = {}): T {
        // Preserve the stock targets and snapshots while forwarding
        // the entire receipt envelope to the native transaction.
        const work = () => core.invoke<T>(rpc, args);
        let method = rpc;
        const envelope = args as { edit: { kind: string }; input: object };
        if (method === "OrbitEdit")
          method = envelope.edit.kind === "deck" ? "RenameDeck" : "UpdateNotes";
        const input = (rpc === "OrbitEdit" ? envelope.input : args) as Record<string, unknown>;
        if (method === "Undo" || method === "Redo") {
          const result = work();
          const { counter } = result as { counter: number };
          record(() => {
            const time = Date.now();
            const rows = storage()
              .prepare(`SELECT guid AS note_guid,ord AS card_ord,field,payload FROM timeline_log
              JOIN timeline_undo USING(diff) WHERE step=? ORDER BY seq DESC`)
              .all(counter) as unknown as (CardRef & Pick<StoredChange, "field" | "payload">)[];
            append(
              rows.map(({ note_guid, card_ord, field, payload }) => {
                const [after, before] = unpack(payload);
                return { note_guid, card_ord, field, before, after, time, origin: method };
              }),
              undoStatus(core).lastStep,
            );
          });
          return result;
        }
        const ids = targets(method, input);
        return Array.isArray(ids)
          ? track(
              ids,
              !!input.noteIds || !!input.nids || method === "UpdateNotes" || method === "AddNote",
              origin,
              work,
              method,
            )
          : work();
      },
    };
  }
  function check(id: string) {
    if (id !== collectionId) throw Error("The collection changed. Reopen Time Machine.");
  }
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
    const events: Event[] = [];
    let eventCount = 0;
    const refs = new Map<string, CardRef & { count: number }>();
    const diffs = new Map<string, Event & { steps: number }>();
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
  const routes = {
    compareTime,
    changeHistory,
    timeMachine({ setId }: { setId?: string } = {}) {
      purge();
      const { where, params } = scope(setId);
      const today = new Date(studyTiming(core).cutoff * 1000);
      today.setDate(today.getDate() - 1);
      const activity = storage()
        .prepare(
          `SELECT time,count(*) AS count FROM timeline_log WHERE ${where} GROUP BY time ORDER BY time`,
        )
        .all(...params) as { time: number; count: number }[];
      return {
        collectionId,
        sets: listSets(),
        setId,
        today: today.getTime(),
        now: Date.now(),
        activity,
        warning,
      };
    },
    clearTimeMachine(input: { collectionId: string }) {
      check(input.collectionId);
      storage().exec("DELETE FROM timeline");
      warning = undefined;
      return null;
    },
  };
  return { routes, tracked, purge, track, membership };
}
