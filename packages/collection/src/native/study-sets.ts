import { setStorage, openLocalSets } from "./study-set-storage.ts";
import { prepareTimeline, timeMachine } from "./time-machine.ts";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "@orbit/anki-core";
import {
  cardKey,
  parsePatch,
  writePatch,
  type CardRef,
  type PatchCard,
  type PatchPreview,
  type PatchPreviewRow,
  type StudySetCommands,
} from "@orbit/contracts";
import { selectedIds } from "./browser/selection.ts";
import { studyTiming } from "./library.ts";

type Local = PatchCard & { id: number; title: string; deck: string };
type Input<K extends keyof StudySetCommands> = StudySetCommands[K]["input"];
type NativeCard = Omit<Local, keyof CardRef | "id"> & { id: string; ref: CardRef };
function localCards(core: CoreCollection, input: { ids: string[] } | { refs: CardRef[] }): Local[] {
  const { cards } = core.invoke<{ cards: NativeCard[] }>("OrbitSync", {
    action: "studyCards",
    ...input,
  });
  return cards.map(({ ref, id, ...card }) => ({ ...ref, ...card, id: Number(id) }));
}
function selection(core: CoreCollection, ids: number[]) {
  const distinct = selectedIds(ids);
  const cards = localCards(core, { ids: distinct.map(String) });
  if (cards.length !== distinct.length) throw Error("Some selected cards are no longer available.");
  return cards;
}
function resolve(core: CoreCollection, refs: CardRef[]) {
  const matches = new Map<string, Local | null>();
  for (const card of localCards(core, {
    refs: refs.map(({ note_guid, card_ord }) => ({ note_guid, card_ord })),
  })) {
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
function planPatch(rows: PatchPreviewRow[], ids: number[]) {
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
  return { suspend, restore };
}
export function studySetStore(core: CoreCollection, profile: string, collectionId: string) {
  let database: DatabaseSync | undefined;
  // A profile may be replaced. Namespace by the Anki collection creation time
  // and always resolve portable identities anew, never persisted local IDs.
  function storage(): DatabaseSync {
    if (sets.importPending())
      throw Error("Repair the study set file before opening local history.");
    if (!database) {
      const [[created]] = core.query("SELECT crt FROM col");
      const db = openLocalSets(core.databasePath, Number(created));
      try {
        prepareTimeline(db);
        database = db;
      } catch (error) {
        db.close();
        throw error;
      }
    }
    return database;
  }
  function check(id: string) {
    if (collectionId !== id) throw Error("The collection changed. Reopen Study sets.");
  }
  // Private sets and manual history live outside the collection journal.
  // Advance only after their local write succeeds. A preview, cancellation
  // or rejected edit must not tell other windows that a save occurred.
  let privateRevision = 0;
  const sets = setStorage(core, storage, () => privateRevision++);
  const { create, read } = sets;
  function edit(input: Input<"editStudySet">) {
    check(input.collectionId);
    if (input.action === "clear") return mutate(input);
    function existing(id: string) {
      return sets.find(id) ?? { name: "", refs: [] };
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
    switch (input.action) {
      case "clear":
        if (storage().prepare("DELETE FROM timeline WHERE manual=1").run().changes)
          privateRevision++;
        return null;
      case "create":
        return create(input.name, selection(core, input.ids));
      case "delete":
        sets.remove(input.id);
        return null;
      case "rename":
        sets.rename(input.id, input.name);
        return input.id;
      case "restore":
        sets.restore(input.id, input.deletedAt);
        return input.id;
      case "add":
      case "remove":
        sets.change(input.action, input.id, selection(core, input.ids));
        return input.id;
      default:
        throw Error("Unknown study set action.");
    }
  }
  const timeline = timeMachine(
    core,
    storage,
    collectionId,
    (refs) => resolve(core, refs),
    () => sets.list().sets,
    read,
  );
  const { purge } = timeline;
  const pending: { cards: PatchCard[]; view: PatchPreview }[] = [];
  const routes = {
    ...timeline.routes,
    studySets() {
      // Listing synced sets needs no private history. The recent-card
      // query below already purges old events before reading them.
      const shelf = sets.list();
      const start = new Date(studyTiming(core).cutoff * 1000);
      start.setDate(start.getDate() - 1);
      return { ...shelf, collectionId, profile, today: start.getTime() };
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
        // Validate the entire selection before publishing a set. A rejected
        // preview must never leave a recoverable deletion on another device.
        const plan = planPatch(rows, input.ids);
        const created = timeline.track(input.ids, false, "Study set", () =>
          sets.applyPatch(plan, draft.cards, input.keepAs),
        );
        count = plan.suspend.length + plan.restore.length;
        // Scheduler undo leaves the saved list in place. Its timeline
        // entry therefore has no link to the scheduler's undo step.
        if (created) timeline.membership(created.id, "", [], created.name, created.refs);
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
    prepare: sets.prepare,
    tracked: timeline.tracked,
    privateRevision: () => privateRevision,
    close() {
      database?.close();
      database = undefined;
    },
  };
}
