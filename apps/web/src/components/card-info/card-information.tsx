import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import type { PreviewSearch } from "@orbit/contracts";
import { WorkspacePath } from "../workspace/workspace-path";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, AppWindow } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { CardInfoDetails } from "./card-info-details";

const load = (id: number | undefined, signal?: AbortSignal) =>
  id ? request("cardInfo", { cardId: id }, signal) : Promise.resolve(undefined);
interface Props {
  previewSearch: PreviewSearch;
  cardId?: number;
  revision: number;
  desktop: boolean;
  detail?: string;
  emptyMessage?: string;
  position?: number;
  total?: number;
  error?: string;
  onBack: () => void;
  onStep: (direction: -1 | 1) => void;
  onEdit: (id: number) => void;
}
export function CardInformation({
  cardId,
  revision,
  previewSearch,
  desktop,
  detail,
  emptyMessage = "No cards match this search.",
  position,
  total,
  error,
  onBack,
  onStep,
  onEdit,
}: Props) {
  const { source, fields: card, error: loadError } = useBrowserDetails(load, cardId, revision);
  const [previewError, setPreviewError] = useState<{ id: number; message: string }>();
  function preview(signal: AbortSignal) {
    if (cardId)
      return request("previewCard", { cardId, search: previewSearch }, signal).catch((e: Error) =>
        setPreviewError({ id: cardId, message: e.message }),
      );
  }
  return (
    <section className="content card-information" aria-labelledby="card-info-title">
      <WorkspacePath
        title="Card info"
        detail={detail}
        backToBrowser={onBack}
        headingId="card-info-title"
        headingRef={focusHeading}
      >
        <div className="actions">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous card"
            disabled={position === undefined || position === 0}
            onClick={() => onStep(-1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next card"
            disabled={position === undefined || position + 1 >= (total ?? 0)}
            onClick={() => onStep(1)}
          >
            <ChevronRight />
          </Button>
          {desktop && (
            <Button variant="secondary" disabled={!card} action={preview}>
              <AppWindow />
              Preview
            </Button>
          )}
          <Button variant="default" disabled={!card} onClick={() => card && onEdit(card.id)}>
            <Pencil />
            Edit note
          </Button>
        </div>
      </WorkspacePath>
      {(error || loadError || (previewError && previewError.id === cardId)) && (
        <Alert variant="destructive">
          <AlertDescription>{error || loadError || previewError?.message}</AlertDescription>
        </Alert>
      )}
      {!error &&
        (total === 0 ? (
          <p className="empty" role="status">
            {emptyMessage}
          </p>
        ) : (
          <Read
            key={cardId}
            source={source}
            fallback={<SkeletonRows aria-label="Loading card" rows={3} />}
            failure={() => null}
          >
            {(card) => card && <CardInfoDetails key={card.id} card={card} asOf={revision} />}
          </Read>
        ))}
    </section>
  );
}
function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus({ preventScroll: true });
}
