import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";

import { DeckPath } from "../deck-library/deck-path";
import { withPreviewAutoplay } from "./preview-audio";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { usePreviewPreferences, type PreviewPreferences } from "./use-preview-preferences";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Badge } from "@orbit/ui/components/ui/badge";
import { usePreviewShortcuts } from "./use-preview-shortcuts";
import type { PreviewCursor } from "@orbit/contracts";
import { usePreviewNavigation } from "./use-preview-navigation";
import { PreviewNavigation } from "./preview-navigation";
import { useEffect, useReducer, useRef } from "react";
import { AnkiCard, type AnkiCardHandle } from "@orbit/anki-renderer";
import { Button } from "@orbit/ui/button";
import { Tags, Volume2 } from "lucide-react";
import { usePreviewFace, type prepareFace } from "./use-preview-face";

export function CardPreview({
  cardId,
  cursor,
  preferences: initial,
  initialFace,
}: {
  cardId: number;
  cursor?: PreviewCursor;
  preferences: PreviewPreferences;
  initialFace: ReturnType<typeof prepareFace>;
}) {
  const { state, dispatch, move } = usePreviewNavigation(cardId, cursor);
  const preferences = usePreviewPreferences(initial);
  const side = preferences.backOnly ? "answer" : state.side;
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    window.addEventListener("orbit:refresh", refresh);
    return () => window.removeEventListener("orbit:refresh", refresh);
  }, []);
  const card = useRef<AnkiCardHandle>(null);
  function changeBackOnly(checked: boolean) {
    dispatch({ type: "front" });
    preferences.change(checked);
  }
  const toggleBackOnly = () => changeBackOnly(!preferences.backOnly);
  const { result, source, error, face } = usePreviewFace(
    state.id,
    side,
    state.typed,
    revision,
    initialFace,
    preferences.backOnly,
  );
  function reveal() {
    if (result?.card.answer) dispatch({ type: "answer", typed: "" });
    else card.current?.reveal();
  }
  function step(direction: number) {
    if (state.moving || !face || face.side !== side || error) return;
    if (direction > 0 && side === "question") reveal();
    else if (direction < 0 && side === "answer" && !preferences.backOnly)
      dispatch({ type: "front" });
    else void move(direction);
  }
  usePreviewShortcuts(step, true, () => card.current?.replay(), toggleBackOnly);
  return (
    <main className="flex h-dvh flex-col bg-surface">
      <header className="preview-heading flex flex-wrap items-center gap-2 border-b border-line py-2 pr-4 pl-[calc(var(--window-controls-width,0px)+16px)]">
        <h1 className="min-w-0 max-w-full text-section">
          {result ? <DeckPath name={result.card.deck} /> : "Card preview"}
        </h1>
        {result && (
          <span className="text-control text-muted-foreground">
            {result.card.noteType} · {result.card.template}
          </span>
        )}
        <div className="ml-auto">
          <Badge variant="secondary">{side === "question" ? "Front" : "Back"}</Badge>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        {error ? (
          <div className="p-4">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        ) : (
          <Read key={state.id} source={source} fallback={<CardFaceLoading />}>
            {(result) => (
              <AnkiCard
                key={state.id}
                onFaceReady={() => window.dispatchEvent(new Event("orbit:content"))}
                ref={card}
                onToggleBackOnly={toggleBackOnly}
                onNavigate={step}
                frameUrl={result.frame}
                face={withPreviewAutoplay(face ?? result.card.face, preferences.backOnly)}
                title="Card content"
                onReveal={(answer) => {
                  dispatch({ type: "answer", typed: answer });
                }}
              />
            )}
          </Read>
        )}
      </div>
      {!!result?.card.tags.length && (
        <div className="flex items-start gap-2 border-t border-line px-3 py-1.5 text-muted-foreground">
          <Tags className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <ul aria-label="Note tags" className="flex max-h-14 flex-wrap gap-1 overflow-y-auto">
            {result.card.tags.map((tag) => (
              <li key={tag}>
                <Badge variant="secondary">
                  <span className="max-w-[min(70vw,24rem)] truncate" title={tag}>
                    {tag}
                  </span>
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(state.error || preferences.error) && (
        <Alert variant="destructive">
          <AlertDescription>{state.error || preferences.error}</AlertDescription>
        </Alert>
      )}
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface px-3 py-2">
        <Field orientation="horizontal" className="mr-auto w-auto">
          <Checkbox
            id="preview-back-only"
            aria-keyshortcuts="B"
            title="Back side only (B)"
            checked={preferences.backOnly}
            aria-busy={preferences.pending || undefined}
            onCheckedChange={changeBackOnly}
          />
          <FieldLabel htmlFor="preview-back-only">Back side only</FieldLabel>
        </Field>
        {cursor && cursor.total > 1 && (
          <PreviewNavigation
            index={state.index}
            total={cursor.total}
            moving={state.moving}
            move={move}
          />
        )}
        {!!face?.audio[face.side].length && (
          <Button
            variant="ghost"
            aria-keyshortcuts="R"
            title="Replay audio (R)"
            onClick={() => card.current?.replay()}
          >
            <Volume2 />
            Replay
          </Button>
        )}
        <Button
          disabled={preferences.backOnly || !face || face.side !== side || !!error}
          onClick={() => {
            if (side === "answer") dispatch({ type: "front" });
            else reveal();
          }}
        >
          {side === "answer" ? "Show front" : "Show back"}
        </Button>
      </footer>
    </main>
  );
}

function CardFaceLoading() {
  return (
    <div
      role="status"
      aria-label="Loading card"
      className="flex h-full min-h-32 flex-col items-center justify-center gap-3 px-8"
    >
      <Skeleton className="h-5 w-2/3 max-w-96" />
      <Skeleton className="h-5 w-1/3 max-w-48" />
    </div>
  );
}
