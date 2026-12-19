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
  initialPreview?: ReturnType<typeof prepareFace>;
  prepared?: InspectorRead<Awaited<ReturnType<typeof loadCardInspector>>>;
  mark: ReactNode;
  navigation: ReactNode;
  focusCommands?: string;
  returnFocus: () => HTMLElement | null;
  previewSearch: PreviewSearch;
  previewCommand: boolean;
  card: BrowserCard;
  flagLabels: Record<string, string>;
  wide: boolean;
  open: boolean;
  onEdit: () => void;
  onCopy: () => void;
  onInfo: () => void;
  desktop: boolean;
  revision: number;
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
