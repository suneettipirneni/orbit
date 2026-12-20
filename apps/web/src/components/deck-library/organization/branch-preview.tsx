import type { DeckOrganization, DeckRow } from "@orbit/contracts";
import { CornerDownRight } from "lucide-react";

interface BranchPreviewProps {
  /** Original branch preview input before local changes. */
  source: DeckOrganization;
  /** Full deck path, including parent names. */
  path: string;
  /** Decks included in this branch preview. */
  decks: DeckRow[];
}

export function BranchPreview({ source, path, decks }: BranchPreviewProps) {
  const counts = new Map(decks.map((deck) => [deck.id, deck.total]));
  const total = source.descendants.length;
  return (
    <section className="branch-preview">
      <h3>New location</h3>
      <p dir="auto">{path || "Enter a deck name"}</p>
      {total > 0 && (
        <>
          <header>
            <h3>
              {total.toLocaleString()} {total === 1 ? "subdeck" : "subdecks"} in this branch
            </h3>
            <small>Cards</small>
          </header>
          <ul>
            {source.descendants.map((child) => (
              <li key={child.id}>
                <CornerDownRight aria-hidden="true" />
                <span dir="auto">
                  {child.path
                    .slice(source.path.length + 2)
                    .split("::")
                    .join(" / ")}
                </span>
                <small>{counts.get(child.id)?.toLocaleString() ?? "—"}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
