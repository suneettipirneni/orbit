import type { TemplateLayout } from "@orbit/contracts";
import { Alert, AlertTitle, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
export function LayoutImpact({
  layout,
  removed,
  added,
  back,
  save,
}: {
  layout: TemplateLayout;
  removed: number[];
  added: number;
  back: () => void;
  save: () => void;
}) {
  return (
    <Alert className="layout-impact" aria-label="Confirm card type changes">
      <AlertTitle>Apply card type changes?</AlertTitle>
      <AlertDescription className="impact-summary">
        {removed.map((i) => (
          <p key={i}>
            Remove <strong>{layout.templates[i].name}</strong> and{" "}
            {layout.cardCounts[i].toLocaleString()} existing{" "}
            {layout.cardCounts[i] === 1 ? "card" : "cards"}.
          </p>
        ))}
        {added > 0 && (
          <p>
            Add {added} card {added === 1 ? "type" : "types"} to this note type. Anki checks{" "}
            {layout.notes.toLocaleString()} {layout.notes === 1 ? "note" : "notes"} for new cards.
          </p>
        )}
      </AlertDescription>
      <div className="actions">
        <Button variant="outline" onClick={back} autoFocus>
          Keep editing
        </Button>
        <Button onClick={save}>Apply and save</Button>
      </div>
    </Alert>
  );
}
