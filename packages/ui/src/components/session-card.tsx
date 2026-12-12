import { OrbitPlanet } from "./orbit-planet";
import { ArrowRight, Check, Play } from "lucide-react";
import { DeckCover } from "./deck-cover";
import { Button } from "./ui/button";

interface SessionCardProps {
  name?: string;
  tone?: string;
  count: number;
  onStudy: () => void;
  onCreateFirst?: () => void;
}

export function SessionCard({ name, tone, count, onStudy, onCreateFirst }: SessionCardProps) {
  return (
    <section className="session-card" aria-label="Next study session">
      {name ? (
        <DeckCover key={name} large tone={tone} />
      ) : (
        <OrbitPlanet celebrate={!onCreateFirst} />
      )}
      <div key={"identity-" + name} className="session-identity">
        <p>
          {name
            ? `Up next · ${count.toLocaleString()} ${count === 1 ? "card" : "cards"}`
            : onCreateFirst
              ? "Get started"
              : "Today"}
        </p>
        <h2>{name ?? (onCreateFirst ? "Your first card" : "All caught up")}</h2>
      </div>
      {name ? (
        <Button
          className="rounded-full px-4"
          onClick={onStudy}
          aria-label={"Start studying " + name}
        >
          <Play className="size-3 fill-current" data-icon="inline-start" /> Start studying
        </Button>
      ) : onCreateFirst ? (
        <Button className="rounded-full px-4" onClick={onCreateFirst}>
          Create first note <ArrowRight data-icon="inline-end" />
        </Button>
      ) : (
        <span className="inline-flex items-center gap-2 text-muted-foreground">
          <Check className="size-4" /> No cards due today
        </span>
      )}
    </section>
  );
}
