import type { prepareFace } from "../card-preview/use-preview-face";
import { InlineCardPreview } from "../card-preview/inline-card-preview";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import type { PreviewSearch } from "@orbit/contracts";
import { InspectorProperties } from "./inspector-properties";
import { useState, type ReactNode } from "react";
import { AppWindow, Pencil, X } from "lucide-react";
import type { BrowserCard } from "@orbit/contracts";
import { CopyNoteButton } from "./copy-note-button";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { request } from "../../lib/api";
import { FieldValues } from "./note-fields";
import { type InspectorRead, useBrowserDetails, loadCardInspector } from "./use-note-fields";
import { InspectorHistory } from "./inspector-history";
import { SideMedia } from "../card-info/side-media";

interface Props {
  /** Each active visit owns its own frame, scripts and typed answer. */
  visitId?: number;
  /** Preview supplied when the view opens. */
  initialPreview?: ReturnType<typeof prepareFace>;
  /** Resource prepared before opening this view. */
  prepared?: InspectorRead<Awaited<ReturnType<typeof loadCardInspector>>>;
  /** Icon displayed next to the label. */
  mark: ReactNode;
  /** Controls for moving between results. */
  navigation: ReactNode;
  /** Keyboard commands exposed for moving focus. */
  focusCommands?: string;
  /** Restores focus to the originating control. */
  returnFocus: () => HTMLElement | null;
  /** Opens a preview of the matching cards. */
  previewSearch: PreviewSearch;
  /** Whether the preview command is available. */
  previewCommand: boolean;
  /** Card being displayed or edited. */
  card: BrowserCard;
  /** Display names for card flags. */
  flagLabels: Record<string, string>;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Opens the selected item for editing. */
  onEdit: () => void;
  /** Handles the copy event. */
  onCopy: () => void;
  /** Handles the info event. */
  onInfo: () => void;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Version used to detect changes to the card inspector. */
  revision: number;
  /** Requests a change in visibility. */
  onOpenChange: (open: boolean) => void;
}
export function CardInspector({
  mark,
  navigation,
  focusCommands,
  returnFocus,
  card,
  flagLabels,
  wide,
  open,
  desktop,
  revision,
  visitId,
  initialPreview,
  prepared,
  previewSearch,
  previewCommand,
  onEdit,
  onCopy,
  onInfo,
  onOpenChange,
}: Props) {
  const [editError, setEditError] = useState<{ id: number; message: string }>();
  const {
    source,
    fields: info,
    boundary,
    error,
  } = useBrowserDetails(loadCardInspector, card.id, revision, prepared);
  const question = info?.question || card.question;
  function preview(signal: AbortSignal) {
    setEditError(undefined);
    return request("previewCard", { cardId: card.id, search: previewSearch }, signal).catch(
      (error: Error) => setEditError({ id: card.id, message: error.message }),
    );
  }
  return (
    <DetailDrawer
      density="compact"
      inline={wide}
      open={open}
      title={question}
      reading={
        <Read
          key={boundary}
          source={source}
          fallback={<SkeletonRows aria-label="Loading note" rows={3} />}
          failure={() => null}
        >
          {(info) => (
            <InlineCardPreview
              paused={visitId === undefined}
              visitId={visitId}
              initial={initialPreview}
              cardId={card.id}
              revision={revision}
              alternate="Fields"
            >
              <div className="inspector-answer inspector-reading">
                <FieldValues fields={info.fields} />
                <SideMedia media={info.questionMedia} />
                <SideMedia media={info.answerMedia} />
              </div>
            </InlineCardPreview>
          )}
        </Read>
      }
      description={card.noteType + " · " + card.template}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (wide && !value) returnFocus()?.focus();
      }}
      returnFocus={returnFocus}
      closeIcon={<X />}
      identity={mark}
      accessory={<CopyNoteButton onClick={onCopy} />}
      actions={
        <>
          <div className="col-span-full" data-workspace-events={focusCommands}>
            {navigation}
          </div>
          <Button onClick={onEdit}>
            <Pencil />
            Edit note
          </Button>
          {desktop ? (
            <Button
              variant="outline"
              data-workspace-command={previewCommand ? "browser-preview" : undefined}
              action={preview}
            >
              <AppWindow />
              Preview
            </Button>
          ) : (
            <Button
              variant="outline"
              action={() =>
                navigator.clipboard
                  .writeText(question)
                  .catch((error: Error) => setEditError({ id: card.id, message: error.message }))
              }
            >
              Copy question
            </Button>
          )}
        </>
      }
    >
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <InspectorProperties card={card} tags={info?.tags ?? []} flagLabels={flagLabels} />
      {info && <InspectorHistory card={info} onInfo={onInfo} />}
      {editError?.id === card.id && (
        <Alert variant="destructive">
          <AlertDescription>{editError.message}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
