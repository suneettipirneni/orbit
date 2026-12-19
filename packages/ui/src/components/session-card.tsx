import type { ReactNode } from "react";
import type { DeckArt } from "@orbit/contracts";
import { OrbitPlanet } from "./orbit-planet";
import { ArrowDownToLine, Check, Play, Plus, Table2 } from "lucide-react";
import { DeckCover } from "./deck-cover";
import { Button } from "./ui/button";

interface SessionCardProps {
  name?: string;
  tone?: DeckArt["tone"];
  cover?: ReactNode;
  count: number;
  onStudy: () => void;
  onBrowse?: () => void;
}

export function FirstSession({
  create,
  importCards,
}: {
  create: () => void;
  importCards?: () => void;
}) {
  return (
    <section className="first-session" aria-label="Next study session">
      <div className="first-session-art" aria-hidden="true">
        <DeckCover tone="iris" large />
        <OrbitPlanet />
        <DeckCover tone="amber" large />
      </div>
      <h2 className="text-display">Start your collection</h2>
      <p className="text-body text-balance text-muted-foreground">
        {importCards
          ? "Write your first note or bring in a deck you already study."
          : "Write a note to create your first cards."}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button onClick={create}>
          <Plus /> Create first note
        </Button>
        {importCards && (
          <Button variant="outline" onClick={importCards}>
            <ArrowDownToLine /> Import cards
          </Button>
        )}
      </div>
    </section>
  );
}

export function SessionCard({ name, tone, cover, count, onStudy, onBrowse }: SessionCardProps) {
  return (
    <section className="session-card" data-cover={tone} aria-label="Next study session">
      {name ? (cover ?? <DeckCover key={name} large tone={tone} />) : <OrbitPlanet celebrate />}
      <div key={"identity-" + name} className="session-identity">
        <p>
          {name ? `Up next · ${count.toLocaleString()} ${count === 1 ? "card" : "cards"}` : "Today"}
        </p>
        <h2>{name ?? "All caught up"}</h2>
      </div>
      {name ? (
        <div className="session-actions">
          <Button
            className="rounded-full px-4"
            action={onStudy}
            aria-label={"Start studying " + name}
          >
            <Play className="size-3 fill-current" data-icon="inline-start" /> Start studying
          </Button>
          {onBrowse && (
            <Button
              variant="ghost"
              className="rounded-full"
              title={"Browse cards in " + name}
              aria-label={"Browse cards in " + name}
              onClick={onBrowse}
            >
              <Table2 aria-hidden="true" /> <span>Browse cards</span>
            </Button>
          )}
        </div>
      ) : (
        <span className="inline-flex items-center gap-2 text-muted-foreground">
          <Check className="size-4" /> No cards due today
        </span>
      )}
    </section>
  );
}
