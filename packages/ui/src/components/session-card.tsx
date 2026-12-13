import { OrbitPlanet } from "./orbit-planet";
import { ArrowDownToLine, Check, Play, Plus } from "lucide-react";
import { DeckCover } from "./deck-cover";
import { Button } from "./ui/button";

interface SessionCardProps {
  name?: string;
  tone?: string;
  count: number;
  onStudy: () => void;
}

export function FirstSession({
  create,
  importCards,
}: {
  create: () => void;
  importCards: () => void;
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
        Write your first note or bring in a deck you already study.
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button onClick={create}>
          <Plus /> Create first note
        </Button>
        <Button variant="outline" onClick={importCards}>
          <ArrowDownToLine /> Import cards
        </Button>
      </div>
    </section>
  );
}

export function SessionCard({ name, tone, count, onStudy }: SessionCardProps) {
  return (
    <section className="session-card" aria-label="Next study session">
      {name ? <DeckCover key={name} large tone={tone} /> : <OrbitPlanet celebrate />}
      <div key={"identity-" + name} className="session-identity">
        <p>
          {name ? `Up next · ${count.toLocaleString()} ${count === 1 ? "card" : "cards"}` : "Today"}
        </p>
        <h2>{name ?? "All caught up"}</h2>
      </div>
      {name ? (
        <Button
          className="rounded-full px-4"
          onClick={onStudy}
          aria-label={"Start studying " + name}
        >
          <Play className="size-3 fill-current" data-icon="inline-start" /> Start studying
        </Button>
      ) : (
        <span className="inline-flex items-center gap-2 text-muted-foreground">
          <Check className="size-4" /> No cards due today
        </span>
      )}
    </section>
  );
}
