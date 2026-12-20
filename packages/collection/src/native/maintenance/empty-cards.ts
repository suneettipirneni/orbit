import { createHash, randomUUID } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
import type { Commands, EmptyCardGroup } from "@orbit/contracts";
import { chars, line, pageRecords } from "../browser/records.ts";

interface NativeGroup {
  /** Identifier of the underlying note. */
  noteId: string;
  /** Card identifiers included in the operation. */
  cardIds: string[];
  /** Whether removing these cards also removes their note. */
  willDeleteNote: boolean;
}
interface Plan {
  /** Identifies the preview used to validate this plan. */
  signature: string;
  /** Preserve notes affected by the conversion. */
  keepNotes?: boolean;
  /** Number of cards in the current scope. */
  cards: number;
  /** Number of notes in the current scope. */
  notes: number;
  /** History step that can reverse this change. */
  undoStep?: number;
  /** Whether the change has been reversed. */
  undone?: boolean;
}

function scan(core: CoreCollection) {
  const { notes: groups } = core.invoke<{ notes: NativeGroup[] }>("GetEmptyCards");
  const byNote = new Map(groups.map((group) => [group.noteId, group]));
  const ids = JSON.stringify([...byNote.keys()]);
  const notes = core.query(
    "SELECT id,guid,mid,tags,flds,sfld FROM notes WHERE id IN (SELECT CAST(value AS INTEGER) FROM json_each(?)) ORDER BY id",
    [ids],
  );
  const cards = core.query(
    "SELECT id,nid,did,ord,type,queue,due,ivl,reps,lapses,odid,odue,left,factor,data,flags FROM cards WHERE nid IN (SELECT CAST(value AS INTEGER) FROM json_each(?)) ORDER BY id",
    [ids],
  );
  const ordinals = new Map(cards.map(([cid, , , ord]) => [Number(cid), Number(ord)]));
  const totals = new Map<number, number>();
  for (const [, nid] of cards) totals.set(Number(nid), (totals.get(Number(nid)) ?? 0) + 1);
  const records = pageRecords(core);
  const rows: EmptyCardGroup[] = notes.map(([id, , mid, , fields, sfld]) => {
    const group = byNote.get(String(id))!;
    const model = records.model(String(mid));
    const title =
      String(sfld ?? "") ||
      String(fields)
        .split("\x1f")
        .map((field) => line(core, field))
        .find((field) => field.trim()) ||
      "";
    const noteId = Number(id);
    const cardIds = group.cardIds.map(Number);
    return {
      noteId,
      title: chars(title, 250),
      cards: cardIds,
      allEmpty: group.willDeleteNote,
      templates: cardIds.map((cid) => {
        const ordinal = ordinals.get(cid)!;
        return model.config.kind === "KIND_CLOZE"
          ? "Cloze " + (ordinal + 1)
          : model.templates[ordinal].name;
      }),
      noteType: model.name,
      totalCards: totals.get(noteId)!,
    };
  });
  const signature = createHash("sha256");
  for (const row of [...notes, ...cards, ...rows])
    signature.update(JSON.stringify(row)).update("\n");
  return { rows, signature: signature.digest("hex") };
}

export function emptyCardCommands(core: CoreCollection) {
  const plans = new Map<string, Plan>();
  const undo = () => core.invoke<{ undo: string; lastStep: number }>("GetUndoStatus");
  function planFor(ticket: string) {
    const plan = plans.get(ticket);
    if (!plan) throw Error("Reopen empty-card cleanup for the current collection.");
    return plan;
  }
  function canUndo(plan: Plan) {
    const status = undo();
    return !!status.undo && !plan.undone && plan.undoStep === status.lastStep;
  }
  return {
    emptyCardCheck() {
      const { rows, signature } = scan(core);
      if (!rows.length) return { rows, ticket: null };
      const ticket = randomUUID().replaceAll("-", "");
      if (plans.size >= 32) plans.delete(plans.keys().next().value!);
      plans.set(ticket, { signature, cards: 0, notes: 0 });
      return { rows, ticket };
    },
    deleteEmptyCards({ ticket, keepNotes }: Commands["deleteEmptyCards"]["input"]) {
      const plan = planFor(ticket);
      if (plan.undone || (plan.keepNotes !== undefined && plan.keepNotes !== keepNotes))
        throw Error("Run the empty-card check again.");
      if (plan.keepNotes === undefined) {
        const { rows, signature } = scan(core);
        if (signature !== plan.signature)
          throw Error("The empty cards or their notes changed. Run the check again.");
        const cardIds = rows.flatMap((row) =>
          row.allEmpty && keepNotes ? row.cards.slice(1) : row.cards,
        );
        if (cardIds.length) {
          core.invoke("RemoveCards", { cardIds });
          plan.undoStep = undo().lastStep;
        }
        plan.keepNotes = keepNotes;
        plan.cards = cardIds.length;
        plan.notes = keepNotes ? 0 : rows.filter((row) => row.allEmpty).length;
      }
      return { cards: plan.cards, notes: plan.notes, canUndo: canUndo(plan) };
    },
    undoEmptyCardCleanup({ ticket }: Commands["undoEmptyCardCleanup"]["input"]) {
      const plan = planFor(ticket);
      if (!plan.undone) {
        if (!canUndo(plan)) throw Error("The collection has a newer undo step.");
        core.invoke("Undo");
        plan.undone = true;
      }
      return null;
    },
  };
}
