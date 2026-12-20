import type { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "@orbit/anki.js";
import {
  cardKey,
  type CardRef,
  type CardChange,
  type ChangeField,
  type SetSummary,
} from "@orbit/contracts";
import { deckSnapshot, snapshot, absent } from "./timeline-snapshot.ts";
import { timelineQueries, retention, type ResolveCards } from "./timeline-queries.ts";
import { appendEvents, unpack, type StoredChange, type TimelineEvent } from "./timeline-log.ts";
import { undoStatus } from "./editor/tickets.ts";
import { studyTiming } from "./library.ts";

export { prepareTimeline } from "./timeline-log.ts";

// Undefined means the RPC has no tracked targets. An empty list still
// needs before/after snapshots for newly created notes and deck changes.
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
  resolve: ResolveCards,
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
  function append(events: TimelineEvent[], step: number | null) {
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
        const events: TimelineEvent[] = [];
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
      const events: TimelineEvent[] = [];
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
  const { scope, compareTime, changeHistory } = timelineQueries(
    core,
    storage,
    resolve,
    readSet,
    check,
    purge,
  );
  const routes = {
    compareTime,
    changeHistory,
    timeMachine({ setId }: { setId?: string } = {}) {
      purge();
      const { where, params } = scope(setId);
      const today = new Date(studyTiming(core).cutoff * 1000);
      today.setDate(today.getDate() - 1);
      // The unscoped histogram needs only the covering time index.
      const source = setId === undefined ? "timeline" : "timeline_log";
      const activity = storage()
        .prepare(
          `SELECT time,count(*) AS count FROM ${source} WHERE ${where} GROUP BY time ORDER BY time`,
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
