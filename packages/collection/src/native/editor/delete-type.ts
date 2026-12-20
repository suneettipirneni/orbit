import type { CoreCollection } from "@orbit/anki.js";
import { typeContents } from "./type-contents.ts";
import type { Commands } from "@orbit/contracts";
import {
  currentUndo,
  operationTickets,
  undoStatus,
  undoTicket,
  type UndoReceipt,
} from "./tickets.ts";

interface Target extends UndoReceipt {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Content fingerprint used to detect changes. */
  digest: string;
}

function deletionScope(core: CoreCollection, modelId: number) {
  const { model, ...scope } = typeContents(core, modelId);
  if (core.query("SELECT id FROM notetypes LIMIT 2").length < 2)
    throw Error("Add another note type before deleting the last one.");
  return { name: model.name, ...scope };
}

export function typeDeletionCommands(core: CoreCollection) {
  const tickets = operationTickets<Target>("Delete note type");
  return {
    previewDeleteType({ modelId }: Commands["previewDeleteType"]["input"]) {
      const { digest, ...impact } = deletionScope(core, modelId);
      return { ...impact, ticket: tickets.issue({ modelId, digest }) };
    },
    deleteType({ ticket }: Commands["deleteType"]["input"]) {
      const target = tickets.get(ticket);
      if (target.undone) throw Error("The note type was restored. Review deletion again.");
      if (!target.undoStatus) {
        if (deletionScope(core, target.modelId).digest !== target.digest)
          throw Error(
            "The note type or its contents changed. Reopen Delete note type to review the impact.",
          );
        core.invoke("RemoveNotetype", { ntid: target.modelId });
        target.undoStatus = undoStatus(core);
      }
      return { canUndo: currentUndo(core, target) };
    },
    undoDeleteType: ({ ticket }: Commands["undoDeleteType"]["input"]) =>
      undoTicket(core, tickets.get(ticket)),
  };
}
