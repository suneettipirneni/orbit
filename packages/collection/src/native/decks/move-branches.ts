import { deckLeaf, joinDeckPath } from "@orbit/contracts";
import { isDeepStrictEqual } from "node:util";
import type { CoreCollection } from "@orbit/anki.js";
import { foldAnkiName } from "@orbit/anki.js/node";
import { branch, deckInfo, deckNames } from "./branches.ts";
import { ticketBook, undo, undoStatus, canUndo, type Applied } from "./tickets.ts";

export function moveBranchCommands(core: CoreCollection) {
  const plans = ticketBook<
    {
      snapshot: ReturnType<typeof deckNames>;
      ids: number[];
      parentId: number | null;
      paths: string[];
    } & Applied
  >("Move deck branches");
  return {
    previewMoveDeckBranches({ deckIds, parentId }: { deckIds: number[]; parentId: number | null }) {
      if (
        !Array.isArray(deckIds) ||
        !deckIds.length ||
        deckIds.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
        (parentId !== null && (!Number.isSafeInteger(parentId) || parentId <= 0))
      )
        throw Error("Choose valid source decks and destination.");
      const snapshot = deckNames(core);
      const selected = [...new Set(deckIds)].map((id) => branch(core, id, snapshot));
      const roots = selected.filter(
        (item) =>
          !selected.some(
            (parent) => parent.id !== item.id && parent.children.some((c) => c.id === item.id),
          ),
      );
      const parent = parentId === null ? undefined : deckInfo(core, parentId);
      if (
        parent &&
        (parent.filtered ||
          roots.some(
            (root) => root.id === parent.id || root.children.some((c) => c.id === parent.id),
          ))
      )
        throw Error("Choose a regular destination outside the selected branches.");
      const moved = new Set(roots.flatMap((root) => [root.id, ...root.children.map((c) => c.id)]));
      const occupied = new Set(
        snapshot.filter((d) => !moved.has(d.id)).map((d) => foldAnkiName(d.path)),
      );
      const paths = roots.map((root) => joinDeckPath(parent?.path, deckLeaf(root.path)));
      for (let i = 0; i < roots.length; i++) {
        for (const item of [roots[i], ...roots[i].children]) {
          const path = foldAnkiName(paths[i] + item.path.slice(roots[i].path.length));
          if (occupied.has(path))
            throw Error(
              "A deck already exists at a destination. Rename the conflicting branch first.",
            );
          occupied.add(path);
        }
      }
      if (roots.every((root, i) => root.path === paths[i]))
        throw Error("These branches are already in that location.");
      return {
        ticket: plans.issue({ snapshot, ids: roots.map((d) => d.id), parentId, paths }),
        paths,
      };
    },
    moveDeckBranches({ ticket }: { ticket: string }) {
      const plan = plans.get(ticket);
      if (plan.step !== undefined) {
        if (plan.undone) throw Error("This move was undone. Start a new move.");
        return { paths: plan.paths, canUndo: canUndo(core, plan) };
      }
      if (!isDeepStrictEqual(deckNames(core), plan.snapshot))
        throw Error("The deck hierarchy changed. Start the move again.");
      core.invoke("ReparentDecks", { deckIds: plan.ids, newParent: plan.parentId ?? 0 });
      plan.step = undoStatus(core).lastStep;
      return { paths: plan.paths, canUndo: canUndo(core, plan) };
    },
    undoMoveDeckBranches: ({ ticket }: { ticket: string }) => undo(core, plans.get(ticket)),
  };
}
