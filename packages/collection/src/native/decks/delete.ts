import type { CoreCollection } from "@orbit/anki-core";
import { branch } from "./branches.ts";
import { canUndo, ticketBook, undo, undoStatus, type Applied } from "./tickets.ts";

function impact(core: CoreCollection, id: number) {
  const source = branch(core, id);
  // Keep the preview and confirmation on the same native path as iOS.
  // Only counts and a fingerprint cross the bridge, even for large decks.
  const {
    revision,
    deleted: deletedCards,
    returned: returnedCards,
    lent: lentCards,
    deletedNotes,
  } = core.invoke<{
    revision: string;
    deleted: number;
    returned: number;
    lent: number;
    deletedNotes: number;
  }>("OrbitSync", { action: "deletionPreview", target: "deck", id: String(id) });
  return {
    digest: revision,
    result: {
      path: source.path,
      subdecks: source.children.map((d) => d.path),
      deletedNotes,
      deletedCards,
      returnedCards,
      lentCards,
      filtered: source.filtered,
      resetsDefault: id === 1 || source.children.some((deck) => deck.id === 1),
    },
  };
}
export function deleteDeckCommands(core: CoreCollection) {
  const plans = ticketBook<{ id: number; digest: string; remaining?: string } & Applied>(
    "Delete deck",
  );
  return {
    previewDeleteDeck({ deckId }: { deckId: number }) {
      const { digest, result } = impact(core, deckId);
      return { ...result, ticket: plans.issue({ id: deckId, digest }) };
    },
    deleteDeck({ ticket }: { ticket: string }) {
      const plan = plans.get(ticket);
      if (plan.undone) throw Error("Deletion was undone. Review the deck again.");
      if (plan.step !== undefined) {
        if (
          !canUndo(core, plan) &&
          core.query("SELECT id FROM decks WHERE id=?", [plan.id]).length &&
          impact(core, plan.id).digest !== plan.remaining
        )
          throw Error("This deck was restored or changed. Review the deck again.");
      } else {
        if (impact(core, plan.id).digest !== plan.digest)
          throw Error(
            "This deck or its cards changed. Reopen Delete deck to review the current counts.",
          );
        core.invoke("RemoveDecks", { dids: [plan.id] });
        plan.step = undoStatus(core).lastStep;
        if (plan.id === 1) plan.remaining = impact(core, 1).digest;
      }
      return { canUndo: canUndo(core, plan) };
    },
    undoDeleteDeck: ({ ticket }: { ticket: string }) => undo(core, plans.get(ticket)),
  };
}
