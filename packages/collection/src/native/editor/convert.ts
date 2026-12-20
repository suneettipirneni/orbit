import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
import type { Commands } from "@orbit/contracts";
import { modelFor } from "./model.ts";
import { noteSelectionSnapshot, selectedNotes } from "./selection.ts";
import {
  currentUndo,
  operationTickets,
  undoStatus,
  undoTicket,
  type UndoReceipt,
} from "./tickets.ts";

interface Selection {
  /** Identifiers included in this selection. */
  ids: number[];
  /** Identifier of the source. */
  sourceId: number;
  /** Content fingerprint used to detect changes. */
  digest: string;
  /** Entries indexed by their original ordinal. */
  byOrdinal: Map<number, number>;
}
interface Plan extends UndoReceipt {
  /** Items included in the current selection. */
  selection: Selection;
  /** Identifier of the target. */
  targetId: number;
  /** Schema describing the selected item. */
  definition: string;
  /** Selected resolution or action. */
  choice?: string;
}
interface Info {
  /** Source field names in schema order. */
  oldFieldNames: string[];
  /** Source template names in schema order. */
  oldTemplateNames: string[];
  /** Destination field names in schema order. */
  newFieldNames: string[];
  /** Destination template names in schema order. */
  newTemplateNames: string[];
  /** Input supplied to this operation. */
  input: { newFields: number[]; newTemplates: number[]; isCloze: boolean };
}
function changeInfo(core: CoreCollection, selection: Selection, targetId: number) {
  const info = core.invoke<Info>("GetChangeNotetypeInfo", {
    oldNotetypeId: selection.sourceId,
    newNotetypeId: targetId,
  });
  const digest = createHash("sha256");
  for (const value of [info, modelFor(core, selection.sourceId), modelFor(core, targetId)])
    digest.update(JSON.stringify(value));
  return { info, definition: digest.digest("hex") };
}
function checkMapping(map: number[], expected: number, limit: number) {
  if (
    !Array.isArray(map) ||
    map.length !== expected ||
    map.some((i) => !Number.isInteger(i) || i < -1 || i >= limit)
  )
    throw Error("The mapping no longer matches the note type.");
  const sources = map.filter((i) => i >= 0);
  if (new Set(sources).size !== sources.length)
    throw Error("Each source can be assigned only once.");
}
export function conversionCommands(core: CoreCollection) {
  const selections = operationTickets<Selection>("Change note type");
  const plans = operationTickets<Plan>("Change note type");
  return {
    noteTypeChangeScope({ mode, ids }: Commands["noteTypeChangeScope"]["input"]) {
      const notes = selectedNotes(core, mode, ids);
      const snap = noteSelectionSnapshot(core, notes);
      const { ntid } = core.invoke<{ ntid: string }>("GetSingleNotetypeOfNotes", {
        noteIds: notes,
      });
      const sourceId = Number(ntid);
      const { entries } = core.invoke<{ entries: { id: string; name: string }[] }>(
        "GetNotetypeNames",
      );
      return {
        ticket: selections.issue({
          ids: notes,
          sourceId,
          digest: snap.digest,
          byOrdinal: snap.byOrdinal,
        }),
        sourceId,
        sourceName: modelFor(core, sourceId).name,
        notes: notes.length,
        cards: snap.cards,
        siblings: mode === "cards" ? snap.cards - new Set(ids).size : 0,
        types: entries.map(({ id, name }) => ({ id: Number(id), name })),
      };
    },
    noteTypeMapping({ ticket, targetId }: Commands["noteTypeMapping"]["input"]) {
      const selection = selections.get(ticket);
      const { info, definition } = changeInfo(core, selection, targetId);
      return {
        ticket: plans.issue({ selection, targetId, definition }),
        fields: info.newFieldNames,
        sources: info.oldFieldNames,
        templates: info.newTemplateNames,
        oldTemplates: info.oldTemplateNames,
        fieldsMap: info.input.newFields,
        cardsMap: info.input.newTemplates,
        cardCounts: info.oldTemplateNames.map((_, i) => selection.byOrdinal.get(i) ?? 0),
        cloze: info.input.isCloze,
      };
    },
    convertNoteType({ ticket, fields, cards }: Commands["convertNoteType"]["input"]) {
      const plan = plans.get(ticket),
        selection = plan.selection;
      const choice = JSON.stringify([fields, cards]);
      if (plan.choice !== undefined) {
        if (plan.undone || plan.choice !== choice)
          throw Error("This conversion was already applied. Reopen Change note type.");
        const canUndo = currentUndo(core, plan);
        if (!canUndo && noteSelectionSnapshot(core, selection.ids).digest === selection.digest)
          throw Error("The original notes were restored. Reopen Change note type.");
        return { canUndo };
      }
      const { info, definition } = changeInfo(core, selection, plan.targetId);
      if (
        definition !== plan.definition ||
        noteSelectionSnapshot(core, selection.ids).digest !== selection.digest
      )
        throw Error("The selected notes, cards or note types changed. Reopen Change note type.");
      checkMapping(fields, info.newFieldNames.length, info.oldFieldNames.length);
      checkMapping(cards, info.input.newTemplates.length, info.oldTemplateNames.length);
      if (
        selection.sourceId === plan.targetId &&
        fields.every((v, i) => v === i) &&
        cards.every((v, i) => v === i)
      )
        throw Error("Choose a different note type or change a mapping.");
      const before = undoStatus(core);
      core.invoke("ChangeNotetype", {
        ...info.input,
        noteIds: selection.ids,
        newFields: fields,
        newTemplates: cards,
      });
      plan.choice = choice;
      const status = undoStatus(core);
      if (status.lastStep !== before.lastStep) plan.undoStatus = status;
      return { canUndo: currentUndo(core, plan) };
    },
    undoTypeConversion: ({ ticket }: Commands["undoTypeConversion"]["input"]) =>
      undoTicket(core, plans.get(ticket)),
  };
}
