interface DeckPathProps {
  /** Deck name used to resolve its path and artwork. */
  name: string;
  /** Use condensed spacing when space is limited. */
  compact?: boolean;
}

/** A display-only deck path. Keep the leaf readable; never change stored names. */
export function DeckPath({ name, compact = false }: DeckPathProps) {
  const parts = name.split("::");
  const leaf = parts.pop() ?? name;
  const parent = parts.join(" › ");
  return (
    <span
      className="inline-flex min-w-0 max-w-full items-baseline gap-1"
      title={name}
      aria-label={name}
    >
      {!compact && parent && (
        <>
          <span className="deck-parent min-w-0 truncate text-muted-foreground">{parent}</span>
          <span className="shrink-0 text-muted-foreground" aria-hidden="true">
            ›
          </span>
        </>
      )}
      <span className="min-w-0 truncate">{leaf}</span>
    </span>
  );
}
