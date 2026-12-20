import type { TypeConversion, TypeMapping } from "@orbit/contracts";
import { count } from "../use-card-batch";

interface ConversionImpactProps {
  /** Correspondence between source and target fields. */
  mapping: TypeMapping;
  /** Values in display order. */
  values: TypeConversion;
}

export function ConversionImpact({ mapping, values }: ConversionImpactProps) {
  const discarded = mapping.sources.filter((_, i) => !values.fields.includes(i)).length;
  const removed = mapping.cloze
    ? 0
    : mapping.cardCounts.reduce((n, c, i) => (values.cards.includes(i) ? n : n + c), 0);
  const losses = [
    discarded && count(discarded, "field"),
    removed && count(removed, "existing card"),
  ].filter(Boolean);
  return (
    <div className="col-span-2 text-caption text-muted-foreground" role="status">
      {!!losses.length && (
        <p className="font-medium text-(--phase-learning)">Removes {losses.join(" and ")}.</p>
      )}
      {mapping.cloze && <p>Unmatched cards can be removed during cloze conversion.</p>}
      <p>Changing note type requires a one-way sync.</p>
    </div>
  );
}
