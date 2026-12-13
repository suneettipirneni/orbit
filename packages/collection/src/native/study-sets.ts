import { prepareTimeline, timeMachine } from "./time-machine.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "@orbit/anki-core";
import {
  cardKey,
  parsePatch,
  reference,
  writePatch,
  type CardRef,
  type PatchCard,
  type PatchPreview,
  type PatchPreviewRow,
  type StudySetCommands,
} from "@orbit/contracts";
import { selectedIds } from "./browser/selection.ts";
import { studyTiming } from "./library.ts";
import { undoStatus } from "./editor/tickets.ts";

type Local = PatchCard & { id: number; title: string; deck: string };
type Input<K extends keyof StudySetCommands> = StudySetCommands[K]["input"];
const columns = `SELECT n.guid,c.ord,c.id,c.queue,substr(n.sfld,1,240),d.name
FROM cards c JOIN notes n ON c.nid=n.id LEFT JOIN decks d ON d.id=coalesce(nullif(c.odid,0),c.did)`;
function localCards(core: CoreCollection, by: "id" | "guid", values: (string | number)[]): Local[] {
  if (!values.length) return [];
  return core
    .query(
      columns +
        " WHERE " +
        (by === "id" ? "c.id" : "n.guid") +
        " IN (SELECT value FROM json_each(?))",
      [JSON.stringify(values)],
    )
    .map(([guid, ord, id, queue, title, deck]) => ({
      note_guid: String(guid),
      card_ord: Number(ord),
      id: Number(id),
      suspended: queue === -1,
      title: String(title),
      deck: String(deck ?? "").replaceAll("\x1f", "::"),
    }));
}
function selection(core: CoreCollection, ids: number[]) {
  const distinct = selectedIds(ids);
  const cards = localCards(core, "id", distinct);
  if (cards.length !== distinct.length) throw Error("Some selected cards are no longer available.");
  return cards;
}
function resolve(core: CoreCollection, refs: CardRef[]) {
  const matches = new Map<string, Local | null>();
  for (const card of localCards(core, "guid", [...new Set(refs.map((r) => r.note_guid))])) {
    const key = cardKey(card);
    matches.set(key, matches.has(key) ? null : card);
  }
  return refs.map((ref) => matches.get(cardKey(ref)));
}
function preview(core: CoreCollection, cards: PatchCard[]): PatchPreviewRow[] {
  return resolve(core, cards).map((card, i) => {
    const ordinal = cards[i].card_ord + 1;
    if (!card)
      return {
        ordinal,
        status: card === null ? "ambiguous" : "missing",
        title: cards[i].note_guid,
        deck: "",
      };
    return {
      ordinal,
      id: card.id,
      title: card.title,
      deck: card.deck,
      status:
        card.suspended === cards[i].suspended ? "same" : card.suspended ? "unsuspend" : "suspend",
    };
  });
}
function apply(core: CoreCollection, rows: PatchPreviewRow[], ids: number[]) {
  const wanted = new Set(selectedIds(ids));
  const suspend: number[] = [],
    restore: number[] = [];
  for (const row of rows) {
    if (!row.id || !wanted.delete(row.id)) continue;
    if (row.status === "suspend") suspend.push(row.id);
    else if (row.status === "unsuspend") restore.push(row.id);
    else throw Error("Select pending changes only.");
  }
  if (wanted.size) throw Error("Review the current patch before applying it.");
  const step = core.invoke<{ val: number }>("AddCustomUndoEntry", { val: "Apply study set" }).val;
  try {
    if (suspend.length) core.invoke("BuryOrSuspendCards", { cardIds: suspend, mode: "SUSPEND" });
    if (restore.length) core.invoke("RestoreBuriedAndSuspendedCards", { cids: restore });
    core.invoke("MergeUndoEntries", { val: step });
  } catch (error) {
    // Both native operations run synchronously on the serialized collection owner.
    // Roll back only our own entry and at most the two operations above.
    for (let i = 0; i < 3; i++) {
      const state = undoStatus(core);
      if (state.lastStep < step || !state.undo) break;
      core.invoke("Undo");
      if (state.lastStep === step) break;
    }
    throw error;
  }
  return suspend.length + restore.length;
}

export function studySetStore(core: CoreCollection, profile: string, collectionId: string) {
  let database: DatabaseSync | undefined;
  // A profile may be replaced. Namespace by the Anki collection creation time
  // and always resolve portable identities anew, never persisted local IDs.
  function storage() {
    if (!database) {
      const [[created]] = core.query("SELECT crt FROM col");
      const db = new DatabaseSync(core.databasePath + "." + Number(created) + ".study.sqlite");
      db.exec(`CREATE TABLE IF NOT EXISTS sets(id TEXT PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,refs TEXT NOT NULL);
 `);
      prepareTimeline(db);
      database = db;
    }
    return database;
  }
  function check(id: string) {
    if (collectionId !== id) throw Error("The collection changed. Reopen Study sets.");
  }
  function title(name: string) {
    if (typeof name !== "string" || !name.trim() || name.length > 180)
      throw Error("Enter a set name up to 180 characters.");
    return name.trim();
  }
  function read(id: string): CardRef[] {
    const row = storage().prepare("SELECT refs FROM sets WHERE id=?").get(id);
    if (!row) throw Error("This study set no longer exists.");
    return JSON.parse(String(row.refs));
  }
  function create(name: string, refs: CardRef[]) {
    const id = randomUUID();
    const result = storage()
      .prepare("INSERT OR IGNORE INTO sets VALUES(?,?,?)")
      .run(id, title(name), JSON.stringify(refs.map(reference)));
    if (!result.changes) throw Error("A study set already uses this name.");
    return id;
  }
  function edit(input: Input<"editStudySet">) {
    check(input.collectionId);
    if (input.action === "clear") return mutate(input);
    function existing(id: string) {
      const row = storage().prepare("SELECT name,refs FROM sets WHERE id=?").get(id);
      return {
        name: String(row?.name ?? ""),
        refs: JSON.parse(String(row?.refs ?? "[]")) as CardRef[],
      };
    }
    const previous = input.action === "create" ? { name: "", refs: [] } : existing(input.id);
    const id = mutate(input) ?? ("id" in input ? input.id : null);
    if (id) {
      const next = existing(id);
      timeline.membership(id, previous.name, previous.refs, next.name, next.refs);
    }
    return input.action === "delete" ? null : id;
  }
  function mutate(input: Input<"editStudySet">) {
    check(input.collectionId);
    const db = storage();
    switch (input.action) {
      case "clear":
        db.exec("DELETE FROM timeline WHERE manual=1");
        return null;
      case "create":
        return create(input.name, selection(core, input.ids));
      case "delete":
        db.prepare("DELETE FROM sets WHERE id=?").run(input.id);
        return null;
      case "rename":
        if (
          !db
            .prepare("UPDATE OR IGNORE sets SET name=? WHERE id=?")
            .run(title(input.name), input.id).changes
        )
          throw Error("Choose a different set name.");
        return input.id;
      case "add":
      case "remove": {
        const cards = new Map(read(input.id).map((r) => [cardKey(r), r]));
        for (const row of selection(core, input.ids)) {
          if (input.action === "add") cards.set(cardKey(row), reference(row));
          else cards.delete(cardKey(row));
        }
        db.prepare("UPDATE sets SET refs=? WHERE id=?").run(
          JSON.stringify([...cards.values()]),
          input.id,
        );
        return input.id;
      }
      default:
        throw Error("Unknown study set action.");
    }
  }
  function listSets() {
    return storage()
      .prepare(
        "SELECT id,name,json_array_length(refs) AS count FROM sets ORDER BY name COLLATE NOCASE",
      )
      .all()
      .map((r) => ({ id: String(r.id), name: String(r.name), count: Number(r.count) }));
  }
  const timeline = timeMachine(
    core,
    storage,
    collectionId,
    (refs) => resolve(core, refs),
    listSets,
  );
  const { purge } = timeline;
  const pending: { cards: PatchCard[]; view: PatchPreview }[] = [];
  const routes = {
    ...timeline.routes,
    studySets() {
      purge();
      const sets = listSets();
      const start = new Date(studyTiming(core).cutoff * 1000);
      start.setDate(start.getDate() - 1);
      return { sets, collectionId, profile, today: start.getTime() };
    },
    studySetCards(input: Input<"studySetCards">) {
      check(input.collectionId);
      const activity = input.id === "recent";
      const times = new Map<string, number>();
      function recent() {
        purge();
        return storage()
          .prepare(
            "SELECT guid,ord,max(time) AS time FROM timeline WHERE manual=1 AND time BETWEEN ? AND ? GROUP BY guid,ord ORDER BY time DESC",
          )
          .all(input.from ?? 0, input.to ?? Date.now())
          .map((row) => {
            const ref = { note_guid: String(row.guid), card_ord: Number(row.ord) };
            times.set(cardKey(ref), Number(row.time));
            return ref;
          });
      }
      const matches = resolve(core, activity ? recent() : read(input.id));
      const ids: number[] = [],
        batches = new Map<number, number>();
      let suspended = 0,
        missing = 0;
      for (const card of matches) {
        if (!card) {
          missing++;
          continue;
        }
        if (activity) {
          if (card.suspended) continue;
          const time = times.get(cardKey(card))!;
          batches.set(time, (batches.get(time) ?? 0) + 1);
        }
        ids.push(card.id);
        if (card.suspended) suspended++;
      }
      return {
        ids,
        suspended,
        missing,
        batches: [...batches].map(([time, count]) => ({ time, count })),
      };
    },
    editStudySet: edit,
    createStudyPatch(input: Input<"createStudyPatch">) {
      check(input.collectionId);
      const cards = selection(core, input.ids);
      return { text: writePatch(cards, input.exact), count: cards.length };
    },
    queueStudyPatch(input: Input<"queueStudyPatch">) {
      check(input.collectionId);
      const cards = parsePatch(input.text);
      if (pending.length >= 5) throw Error("Finish reviewing your open study sets first.");
      pending.push({
        cards,
        view: { name: input.name, token: randomUUID(), rows: preview(core, cards) },
      });
      return null;
    },
    studyPatchPreview: () => pending[0]?.view ?? null,
    decideStudyPatch(input: Input<"decideStudyPatch">) {
      const draft = pending[0];
      if (!draft || input.token !== draft.view.token)
        throw Error("This preview expired. Reopen the file.");
      let count = 0;
      if (input.action === "apply") {
        const rows = preview(core, draft.cards);
        if (JSON.stringify(rows) !== JSON.stringify(draft.view.rows)) {
          draft.view = { ...draft.view, rows, token: randomUUID() };
          throw Error("Your collection changed. Review the updated preview.");
        }
        // Anki undo only affects scheduling. Saving the independent set is optional.
        const created = input.keepAs === undefined ? undefined : create(input.keepAs, draft.cards);
        try {
          count = timeline.track(input.ids, false, "Study set", () => apply(core, rows, input.ids));
        } catch (error) {
          if (created) storage().prepare("DELETE FROM sets WHERE id=?").run(created);
          throw error;
        }
        if (created) timeline.membership(created, "", [], input.keepAs!.trim(), draft.cards);
      } else if (input.action === "save") {
        const id = create(input.name, draft.cards);
        timeline.membership(id, "", [], input.name.trim(), draft.cards);
      } else if (input.action !== "cancel") throw Error("Unknown patch action.");
      pending.shift();
      return count;
    },
  };
  return {
    routes,
    tracked: timeline.tracked,
    close() {
      database?.close();
    },
  };
}
