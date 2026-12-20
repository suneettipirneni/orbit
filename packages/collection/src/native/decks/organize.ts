import type { CoreCollection } from "@orbit/anki.js";
import {
  deckLeaf,
  parentDeckPath,
  joinDeckPath,
  normalizeDeckLeaf,
  type Commands,
} from "@orbit/contracts";
import { foldAnkiName } from "@orbit/anki.js/node";
import { editReceipt } from "../edit-receipt.ts";
import { branch, deckInfo, deckNames } from "./branches.ts";
import { canUndo, ticketBook, undo, undoStatus, type Applied } from "./tickets.ts";
export function organizeCommands(core: CoreCollection) {
  const plans = ticketBook<
    { source: ReturnType<typeof branch>; choice?: string; result?: string } & Applied
  >("Organize deck");
  type Rename = Commands["organizeDeck"]["input"];
  function receipt(input: Rename) {
    // The ticket already identifies the source deck. Keep the destination
    // and typed name in the fingerprint, even after the plan cache expires.
    return editReceipt(core, input.ticket, "deck", [input.name, input.parentId, input.parentPath]);
  }
  function saved(input: Rename, command: ReturnType<typeof receipt>) {
    if (!command?.saved || command.path == null) return null;
    const plan = plans.find(input.ticket);
    // A recovered path survives restart. The native undo stack does not.
    return { path: command.path, canUndo: !!plan && canUndo(core, plan) };
  }
  return {
    organizeDeckResult: (input: Rename) => saved(input, receipt(input)),
    organizeDeckOptions({ deckId }: { deckId: number }) {
      const source = branch(core, deckId),
        blocked = new Set([deckId, ...source.children.map((d) => d.id)]);
      const parents = deckNames(core, false).filter((d) => !blocked.has(d.id));
      const parentPath = parentDeckPath(source.path);
      return {
        ticket: plans.issue({ source }),
        path: source.path,
        name: deckLeaf(source.path),
        parentId: parents.find((d) => d.path === parentPath)?.id ?? null,
        parents,
        descendants: source.children,
      };
    },
    organizeDeck(input: Commands["organizeDeck"]["input"]) {
      const command = receipt(input);
      const recovered = saved(input, command);
      if (recovered) {
        if (plans.find(input.ticket)?.undone)
          throw Error("This change was already applied. Reopen Organize deck.");
        return recovered;
      }
      const plan = plans.get(input.ticket);
      const name = normalizeDeckLeaf(input.name);
      if (
        !name ||
        input.name.includes("::") ||
        Array.from(input.name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
      )
        throw Error("Enter a single deck name. Choose its parent separately.");
      const choice = JSON.stringify([name, input.parentId, input.parentPath]);
      if (plan.choice) {
        if (plan.undone || plan.choice !== choice)
          throw Error("This change was already applied. Reopen Organize deck.");
        return { path: plan.result!, canUndo: canUndo(core, plan) };
      }
      const source = branch(core, plan.source.id);
      if (JSON.stringify(source) !== JSON.stringify(plan.source))
        throw Error("The deck hierarchy changed. Reopen Organize deck.");
      if (input.parentId !== null) {
        const parent = deckInfo(core, input.parentId);
        if (parent.path !== input.parentPath)
          throw Error("The destination changed. Choose its current location.");
        if (
          parent.filtered ||
          parent.id === source.id ||
          source.children.some((c) => c.id === parent.id)
        )
          throw Error("Choose a regular parent deck outside this branch.");
      } else if (input.parentPath) throw Error("Choose the collection or an existing parent deck.");
      const path = joinDeckPath(input.parentPath, name);
      if (path === source.path) throw Error("Change the deck name or its parent.");
      if (
        deckNames(core).some(
          (d) => d.id !== source.id && foldAnkiName(d.path) === foldAnkiName(path),
        )
      )
        throw Error("A deck with this name already exists in that location.");
      const args = { deckId: source.id, newName: path };
      const result = command?.commit(args);
      if (!command) core.invoke("RenameDeck", args);
      plan.choice = choice;
      plan.result = result?.path ?? deckInfo(core, source.id).path;
      plan.step = undoStatus(core).lastStep;
      return { path: plan.result, canUndo: canUndo(core, plan) };
    },
    undoOrganizeDeck: ({ ticket }: { ticket: string }) => undo(core, plans.get(ticket)),
  };
}
