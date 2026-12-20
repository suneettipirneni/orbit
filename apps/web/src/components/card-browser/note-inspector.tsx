import { InlineCardPreview } from "../card-preview/inline-card-preview";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Badge } from "@orbit/ui/components/ui/badge";
import { useState } from "react";
import { request } from "../../lib/api";
import { DeckPath } from "../deck-library/deck-path";
import { DeckMark } from "../deck-library/deck-mark";
import { AppWindow, ChevronRight, FileChartColumn, Files, Pencil, X } from "lucide-react";
import type { BrowserNote, PreviewSearch } from "@orbit/contracts";
import type { ReactNode } from "react";
import { CopyNoteButton } from "./copy-note-button";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { type InspectorRead, useBrowserDetails, loadNoteDetails } from "./use-note-fields";
import { FieldValues, NoteTags } from "./note-fields";

interface Props {
  /** Resource prepared before opening this view. */
  prepared?: InspectorRead<Awaited<ReturnType<typeof loadNoteDetails>>>;
  /** Opens a preview of the matching cards. */
  previewSearch: PreviewSearch;
  /** Whether the preview command is available. */
  previewCommand: boolean;
  /** Icon displayed next to the label. */
  mark: ReactNode;
  /** Controls for moving between results. */
  navigation: ReactNode;
  /** Keyboard commands exposed for moving focus. */
  focusCommands?: string;
  /** Restores focus to the originating control. */
  returnFocus: () => HTMLElement | null;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Note associated with the current card or edit. */
  note: BrowserNote;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Version used to detect changes to the note inspector. */
  revision: number;
  /** Handles the info event. */
  onInfo: () => void;
  /** Opens the selected item for editing. */
  onEdit: () => void;
  /** Handles the copy event. */
  onCopy: () => void;
  /** Handles the show cards event. */
  onShowCards: (query: string) => void;
  /** Requests a change in visibility. */
  onOpenChange: (open: boolean) => void;
}
export function NoteInspector({
  previewSearch,
  previewCommand,
  mark,
  navigation,
  focusCommands,
  returnFocus,
  desktop,
  note,
  wide,
  open,
  revision,
  prepared,
  onInfo,
  onEdit,
  onCopy,
  onShowCards,
  onOpenChange,
}: Props) {
  const [previewError, setPreviewError] = useState<{ id: number; message: string }>();
  const {
    source: read,
    fields: details,
    boundary,
    error,
  } = useBrowserDetails(loadNoteDetails, note.id, revision, prepared);
  return (
    <DetailDrawer
      density="compact"
      inline={wide}
      open={open}
      title={note.title}
      reading={
        details &&
        (details.cards[0] ? (
          <InlineCardPreview cardId={details.cards[0].id} revision={revision} alternate="Fields">
            <div className="inspector-answer inspector-reading">
              <FieldValues fields={details.fields} />
            </div>
          </InlineCardPreview>
        ) : (
          <div className="inspector-answer inspector-reading">
            <FieldValues fields={details.fields} title={note.title} />
          </div>
        ))
      }
      description={note.noteType}
      closeIcon={<X />}
      identity={mark}
      accessory={<CopyNoteButton iconOnly onClick={onCopy} />}
      returnFocus={returnFocus}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (wide && !value) returnFocus()?.focus();
      }}
      actions={
        <>
          <div className="col-span-full" data-workspace-events={focusCommands}>
            {navigation}
          </div>
          <Button onClick={onEdit}>
            <Pencil />
            Edit note
          </Button>
          {desktop && (
            <Button
              variant="outline"
              data-workspace-command={previewCommand ? "browser-preview" : undefined}
              disabled={!details?.cards[0]}
              action={(signal) => {
                const cardId = details?.cards[0]?.id;
                if (cardId) {
                  setPreviewError(undefined);
                  return request("previewCard", { cardId, search: previewSearch }, signal).catch(
                    (error: Error) => setPreviewError({ id: note.id, message: error.message }),
                  );
                }
              }}
            >
              <AppWindow /> Preview
            </Button>
          )}
          {!desktop && (
            <Button
              variant="outline"
              disabled={!note.cardCount}
              onClick={() => onShowCards("nid:" + note.id)}
            >
              <Files />
              Show cards
            </Button>
          )}
        </>
      }
    >
      {previewError?.id === note.id && (
        <Alert variant="destructive">
          <AlertDescription>{previewError.message}</AlertDescription>
        </Alert>
      )}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : (
        <Read
          key={boundary}
          source={read}
          fallback={<SkeletonRows aria-label="Loading note" rows={3} />}
          failure={() => null}
        >
          {(details) => (
            <>
              <NoteTags tags={details.tags} />
              <section className="inspector-cards">
                <header>
                  <div className="mr-auto flex items-center gap-1.5">
                    <h3>Cards</h3>
                    <Badge variant="outline">{details.cards.length}</Badge>
                  </div>
                  {details.cards.length > 0 && (
                    <Button
                      size="xs"
                      variant="ghost"
                      data-workspace-command="browser-card-info"
                      onClick={onInfo}
                    >
                      <FileChartColumn /> Card info
                    </Button>
                  )}
                  {desktop && details.cards.length > 0 && (
                    <Button size="xs" variant="ghost" onClick={() => onShowCards("nid:" + note.id)}>
                      Show cards
                    </Button>
                  )}
                </header>
                <ul className="linked-cards">
                  {details.cards.map((card) => (
                    <li key={card.id}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-auto w-full gap-2 py-2 text-left"
                        type="button"
                        onClick={() => onShowCards("cid:" + card.id)}
                      >
                        <DeckMark name={card.deck} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{card.template}</span>
                          <small className="flex text-caption text-muted-foreground">
                            <DeckPath name={card.deck} />
                          </small>
                        </span>
                        <Badge variant="secondary" className="grid-state" data-state={card.state}>
                          {card.state}
                        </Badge>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 text-muted-foreground"
                        />
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </Read>
      )}
    </DetailDrawer>
  );
}
