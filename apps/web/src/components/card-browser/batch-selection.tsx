import { Button } from "@orbit/ui/button";
import { useRef } from "react";
import { X } from "lucide-react";
import type { CardBatch } from "./use-card-batch";
import type { BrowserMode, BrowserResults } from "./use-card-search";

export function BatchSelection({
  batch,
  result,
  mode,
  revision,
  selectAll,
  commands,
}: {
  batch: CardBatch;
  result?: BrowserResults;
  mode: BrowserMode;
  revision: number;
  selectAll: () => void;
  commands: React.ReactNode;
}) {
  const count = useRef<HTMLElement>(null);
  const offerAll =
    result &&
    !batch.panel &&
    result.total > result.rows.length &&
    batch.ids.size < result.total &&
    result.rows.every((row) => batch.ids.has(row.id));
  const quantity = batch.ids.size.toLocaleString();
  let label = quantity + " selected";
  if (batch.matchesRevision === revision && batch.ids.size === result?.total)
    label = "All " + quantity + " selected";
  return (
    <span className="batch-count">
      <strong ref={count} tabIndex={-1} aria-live="polite">
        {label}
      </strong>
      {offerAll && (
        <Button
          variant="ghost"
          size="xs"
          disabled={batch.saving}
          onClick={() => {
            count.current?.focus();
            selectAll();
          }}
        >
          Select all {result.total.toLocaleString()} {mode}
        </Button>
      )}
      {commands}
      <Button
        variant="ghost"
        type="button"
        size="icon-sm"
        aria-label="Clear selection"
        title="Clear selection"
        disabled={batch.saving}
        onClick={() => batch.dispatch({ type: "clear" })}
      >
        <X />
      </Button>
    </span>
  );
}
