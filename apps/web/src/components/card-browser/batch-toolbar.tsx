import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import type { PreviewSearch } from "@orbit/contracts";
import { BatchCardActions } from "./batch-card-actions";
import { SelectionMark } from "./selection-mark";
import { AppWindow, Layers2, Tags } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { CardBatch } from "./use-card-batch";

export function BatchToolbar({
  batch,
  onExport,
  labels,
  selection,
  setActions,
  previewSearch,
  mode,
  revision,
  current,
}: {
  batch: CardBatch;
  onExport?: () => void;
  selection: React.ReactNode;
  setActions: React.ReactNode;
  labels: Record<string, string>;
  previewSearch?: PreviewSearch;
  mode: "cards" | "notes";
  revision: number;
  current?: number;
}) {
  if (!batch.ids.size)
    return (
      (batch.notice || batch.error) && (
        <div className="schedule-notice">
          <span role="status">{batch.notice}</span>
          {batch.undo && (
            <Button
              variant="ghost"
              size="sm"
              disabled={batch.saving}
              action={() => batch.undoChange()}
            >
              Undo
            </Button>
          )}
          {batch.error && (
            <Alert variant="destructive">
              <AlertDescription>{batch.error}</AlertDescription>
            </Alert>
          )}
        </div>
      )
    );
  return (
    <div
      className="batch-toolbar"
      role="group"
      aria-label={mode === "cards" ? "Selected card actions" : "Selected note actions"}
    >
      {selection}
      {setActions}
      <ButtonGroup aria-label="Organize selected notes">
        <Button
          id="open-card-move"
          title="Move deck"
          aria-label="Move deck"
          className="batch-organize"
          data-workspace-command=""
          variant="ghost"
          size="sm"
          disabled={batch.saving || !batch.cardIds?.size}
          aria-expanded={batch.panel === "move"}
          onClick={() => batch.dispatch({ type: "open", panel: "move" })}
        >
          <Layers2 />
          <span>Move deck</span>
        </Button>
        <Button
          id="open-batch-tags"
          title="Tags"
          aria-label="Tags"
          className="batch-organize"
          data-workspace-command=""
          variant="ghost"
          size="sm"
          disabled={batch.saving}
          aria-expanded={batch.panel === "tags"}
          onClick={() => batch.dispatch({ type: "open", panel: "tags" })}
        >
          <Tags />
          <span>Tags</span>
        </Button>
        <SelectionMark batch={batch} mode={mode} revision={revision} current={current} />
      </ButtonGroup>
      {previewSearch && (
        <Button
          variant="ghost"
          size="sm"
          className="batch-preview"
          data-workspace-command="browser-preview"
          title="Preview selected cards"
          aria-label="Preview"
          disabled={batch.saving || !batch.cardIds?.size}
          action={() => batch.preview(previewSearch)}
        >
          <AppWindow />
          <span>Preview</span>
        </Button>
      )}
      <BatchCardActions batch={batch} labels={labels} onExport={onExport} />
      {batch.notice && (
        <span role="status" className="text-caption text-muted-foreground">
          {batch.notice}
        </span>
      )}
      {batch.undo && (
        <Button variant="ghost" size="sm" disabled={batch.saving} action={() => batch.undoChange()}>
          Undo
        </Button>
      )}
      {batch.cardError && (
        <Alert variant="destructive">
          <AlertDescription>{batch.cardError}</AlertDescription>
        </Alert>
      )}
      {batch.error && !batch.panel && (
        <Alert variant="destructive" className="basis-full">
          <AlertDescription>{batch.error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
