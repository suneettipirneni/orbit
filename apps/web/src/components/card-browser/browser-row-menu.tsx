import { RowShortcut } from "./row-shortcut";
import { useRef, type ReactNode } from "react";
import {
  AppWindow,
  Download,
  FilePenLine,
  FileChartColumn,
  FileText,
  Layers2,
  Tags,
  Trash2,
} from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@orbit/ui/components/ui/context-menu";
import type { NoteEditorTarget, PreviewSearch } from "@orbit/contracts";
import type { BrowserMode } from "./use-card-search";
import type { CardBatch } from "./use-card-batch";
import { count } from "./use-card-batch";
import { RowSchedulingMenu } from "./row-scheduling-menu";

interface Props {
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Group of records to process together. */
  batch: CardBatch;
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
  /** Display text indexed by the corresponding key. */
  labels: Record<string, string>;
  /** Preview of the proposed result. */
  preview?: PreviewSearch;
  /** Opens the selected item for editing. */
  edit: (target: NoteEditorTarget) => void;
  /** Starts an export for the selected records. */
  exportSelection?: () => void;
  /** Moves keyboard focus to the requested row. */
  focusRow: (id: number) => void;
  /** Opens the selected card’s details. */
  showCardInfo: (id: number) => void;
}
export function BrowserRowMenu({
  children,
  batch,
  mode,
  labels,
  preview,
  edit,
  exportSelection,
  focusRow,
  showCardInfo,
}: Props) {
  const restoreFocus = useRef<HTMLElement | null>(null);
  const [id] = batch.ids;
  const single = batch.ids.size === 1;
  const target = mode === "cards" ? { cardId: id } : { noteId: id };
  const ready = !!batch.cardIds?.size;
  return (
    <ContextMenu
      disabled={batch.saving}
      onOpenChange={(open, details) => {
        if (!open) {
          if (details.reason !== "escape-key") restoreFocus.current = null;
          return;
        }
        const element = details.event.target;
        const row =
          element instanceof Element ? element.closest<HTMLElement>("tr[data-browser-row]") : null;
        if (!row || batch.saving) {
          details.cancel();
          return;
        }
        restoreFocus.current =
          (element instanceof Element &&
            element.closest<HTMLElement>("tr[data-browser-row] :is(button, [tabindex])")) ||
          row.querySelector<HTMLElement>("button[id]");
        const id = Number(row.dataset.browserRow);
        batch.dispatch({ type: "contextRow", id });
        focusRow(id);
      }}
    >
      {children}
      <ContextMenuContent
        aria-label="Row actions"
        className="min-w-48"
        finalFocus={() => restoreFocus.current ?? false}
      >
        <ContextMenuGroup>
          <ContextMenuLabel>
            {count(batch.ids.size, mode === "cards" ? "card" : "note")} selected
          </ContextMenuLabel>
          {single && (
            <ContextMenuItem onClick={() => edit(target)}>
              <FilePenLine /> Edit note <RowShortcut command="browser-go-note" />
            </ContextMenuItem>
          )}
          {single && (
            <ContextMenuItem disabled={mode === "notes" && !ready} onClick={() => showCardInfo(id)}>
              <FileChartColumn />
              Card info <RowShortcut command="browser-card-info" />
            </ContextMenuItem>
          )}
          {preview && (
            <ContextMenuItem disabled={!ready} onClick={() => batch.preview(preview)}>
              <AppWindow /> Preview <RowShortcut command="browser-preview" />
            </ContextMenuItem>
          )}
          <ContextMenuItem
            disabled={!ready}
            onClick={() => batch.dispatch({ type: "open", panel: "move" })}
          >
            <Layers2 /> Move to deck… <RowShortcut command="open-card-move" />
          </ContextMenuItem>
          <ContextMenuItem onClick={() => batch.dispatch({ type: "open", panel: "tags" })}>
            <Tags /> Edit tags… <RowShortcut command="open-batch-tags" />
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <RowSchedulingMenu batch={batch} labels={labels} />
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <FileText /> Note actions
          </ContextMenuSubTrigger>
          <ContextMenuSubContent aria-label="Note actions">
            {single && (
              <ContextMenuItem onClick={() => edit({ copy: target })}>
                Create copy… <RowShortcut command="create-note-copy" />
              </ContextMenuItem>
            )}
            <ContextMenuItem onClick={() => void batch.mark(mode, true)}>
              Mark notes <RowShortcut command="toggle-note-mark" />
            </ContextMenuItem>
            <ContextMenuItem onClick={() => void batch.mark(mode, false)}>
              Unmark notes
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={() => batch.dispatch({ type: "open", panel: "replace" })}>
              Find and replace… <RowShortcut command="open-replace" />
            </ContextMenuItem>
            <ContextMenuItem onClick={() => batch.dispatch({ type: "open", panel: "type" })}>
              Change note type… <RowShortcut command="open-change-note-type" />
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        {exportSelection && (
          <ContextMenuItem onClick={exportSelection}>
            <Download /> Export selection… <RowShortcut command="export-selection" />
          </ContextMenuItem>
        )}
        <ContextMenuItem
          variant="destructive"
          onClick={() => batch.dispatch({ type: "open", panel: "delete" })}
        >
          <Trash2 /> Delete notes… <RowShortcut command="open-delete-notes" />
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
