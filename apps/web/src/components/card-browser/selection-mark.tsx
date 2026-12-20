import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { MarkButton } from "./note-mark";
import type { CardBatch } from "./use-card-batch";
import { useRowTagSummary } from "./use-tag-summary";

interface SelectionMarkProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Determines how to interpret the current input. */
  mode: "cards" | "notes";
  /** Version used to detect changes to the selection mark. */
  revision: number;
  /** Value in effect when this snapshot was taken. */
  current?: number;
}

export function SelectionMark({ batch, mode, revision, current }: SelectionMarkProps) {
  const currentId = current && batch.ids.has(current) ? current : [...batch.ids][0];
  const { data: fields, error } = useRowTagSummary(mode, currentId, revision);
  const markCount = fields?.tags.find((tag) => tag.name.toLowerCase() === "marked")?.notes ?? 0;
  const marked = !!fields && fields.notes === markCount;
  return (
    <>
      <MarkButton
        command
        bulk
        busy={batch.saving || !fields}
        marked={marked}
        change={() => void batch.toggle({ action: "mark" }, currentId)}
      />
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </>
  );
}
