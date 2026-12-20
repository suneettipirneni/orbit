import type { CoreCollection } from "@orbit/anki.js";
import {
  isStockNoteType,
  stockNoteTypes,
  type Commands,
  type StockNoteType,
} from "@orbit/contracts";
import {
  currentUndo,
  operationTickets,
  undoStatus,
  undoTicket,
  type UndoReceipt,
} from "./tickets.ts";
import { typeContents } from "./type-contents.ts";

interface Target extends UndoReceipt {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Value before the current edits. */
  original: StockNoteType | null;
  /** Content fingerprint used to detect changes. */
  digest: string;
  /** Outcome recorded when applying the change. */
  applied?: StockNoteType;
}

function names(parts: { name: string }[]) {
  return parts.map((part) => part.name);
}

function stockLayout(core: CoreCollection, kind: StockNoteType) {
  const { json } = core.invoke<{ json: string }>("GetStockNotetypeLegacy", { kind });
  const record = JSON.parse(Buffer.from(json, "base64").toString("utf8"));
  return { kind, fields: names(record.flds), templates: names(record.tmpls) };
}

export function typeRestoreCommands(core: CoreCollection) {
  const tickets = operationTickets<Target>("Restore defaults");
  return {
    previewRestoreType({ modelId }: Commands["previewRestoreType"]["input"]) {
      const { model, digest, notes, cards } = typeContents(core, modelId);
      const kind = model.config.originalStockKind?.replace(/^ORIGINAL_STOCK_KIND_/, "KIND_");
      const original = isStockNoteType(kind) ? kind : null;
      const kinds = original ? [original] : Object.keys(stockNoteTypes).filter(isStockNoteType);
      return {
        ticket: tickets.issue({ modelId, original, digest }),
        original,
        name: model.name,
        notes,
        cards,
        fields: names(model.fields),
        templates: names(model.templates),
        choices: kinds.map((k) => stockLayout(core, k)),
      };
    },
    restoreType({ ticket, kind }: Commands["restoreType"]["input"]) {
      const target = tickets.get(ticket);
      if (!isStockNoteType(kind) || (target.original && target.original !== kind))
        throw Error("Choose the original built-in note type.");
      if (target.undone || (target.applied && target.applied !== kind))
        throw Error("Reopen Restore defaults to review this change.");
      if (!target.applied) {
        if (typeContents(core, target.modelId).digest !== target.digest)
          throw Error("The note type or its cards changed. Reopen Restore defaults.");
        const before = undoStatus(core);
        core.invoke("RestoreNotetypeToStock", {
          notetypeId: { ntid: target.modelId },
          ...(target.original ? {} : { forceKind: kind }),
        });
        target.applied = kind;
        const after = undoStatus(core);
        if (after.lastStep !== before.lastStep) target.undoStatus = after;
      }
      const canUndo = currentUndo(core, target);
      if (
        target.undoStatus &&
        !canUndo &&
        typeContents(core, target.modelId).digest === target.digest
      )
        throw Error("The original note type was restored. Reopen Restore defaults.");
      return { canUndo };
    },
    undoRestoreType: ({ ticket }: Commands["undoRestoreType"]["input"]) =>
      undoTicket(core, tickets.get(ticket)),
  };
}
