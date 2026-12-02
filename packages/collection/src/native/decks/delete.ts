import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";
import { branch } from "./branches.ts";
import { canUndo, ticketBook, undo, undoStatus, type Applied } from "./tickets.ts";

function impact(core: CoreCollection, id: number) {
  const source = branch(core, id);
  const ids = new Set([id, ...source.children.map((d) => d.id)]);
  const scope = JSON.stringify([...ids]);
  const rows = core.query(
    `SELECT id,nid,did,odid FROM cards WHERE nid IN
 (SELECT nid FROM cards WHERE did IN (SELECT value FROM json_each(?)) OR odid IN (SELECT value FROM json_each(?))) ORDER BY id`,
    [scope, scope],
  );
  const removed = new Set<number>(),
    surviving = new Set<number>();
  let deletedCards = 0,
    returnedCards = 0,
    lentCards = 0;
  const hash = createHash("sha256").update(JSON.stringify(source));
  for (const row of rows) {
    const [, nid, did, odid] = row.map(Number);
    hash.update(JSON.stringify(row));
    if (ids.has(odid || did)) {
      removed.add(nid);
      deletedCards++;
      if (!ids.has(did)) lentCards++;
    } else {
      surviving.add(nid);
      if (ids.has(did)) returnedCards++;
    }
  }
  const deletedNotes = [...removed].filter((n) => !surviving.has(n)).length;
  return {
    digest: hash.digest("hex"),
    result: {
      path: source.path,
      subdecks: source.children.map((d) => d.path),
      deletedNotes,
      deletedCards,
      returnedCards,
      lentCards,
      filtered: source.filtered,
      resetsDefault: ids.has(1),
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
