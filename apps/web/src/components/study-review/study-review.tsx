import { useStudyScheduling } from "./use-study-scheduling";
import { Alert, AlertAction, AlertDescription } from "@orbit/ui/components/ui/alert";
import { AnkiCard, type AnkiCardHandle, type RenderedFace } from "@orbit/anki-renderer";
import { Button } from "@orbit/ui/button";
import { useReducer, useRef, useState, type CSSProperties } from "react";
import { request } from "../../lib/api";
import { usePreviewFace } from "../card-preview/use-preview-face";
import { StudyGrades, type Rating } from "./study-grades";
import { StudyHeader } from "./study-header";
import { useStudyKeys } from "./use-study-keys";
import { useStudyQueue, type StudyCard } from "./use-study-queue";

import { useAutoAdvance } from "./use-auto-advance";

interface TurnState {
  playing: boolean;
  reminder: string;
  typed?: string;
  renderedFace?: RenderedFace;
  pending: boolean;
  rating?: Rating;
  error: string;
  height: number;
}

function StudyTurn({
  id,
  card,
  revision,
  refresh,
  autoAdvance,
  setAutoAdvance,
}: {
  id: string;
  card: StudyCard;
  revision: number;
  refresh: () => void;
  autoAdvance: boolean;
  setAutoAdvance: (value: boolean) => void;
}) {
  const [state, update] = useReducer(
    (s: TurnState, change: Partial<TurnState>) => ({ ...s, ...change }),
    { pending: false, error: "", height: 0, playing: false, reminder: "" },
  );
  const frame = useRef<AnkiCardHandle>(null);
  const actionPending = useRef(false);
  const answer = state.typed !== undefined;
  const side = answer ? "answer" : "question";
  const { result, error } = usePreviewFace(card.cardId, side, state.typed ?? "", revision);
  const face = result?.card.face;
  const scheduling = useStudyScheduling(id, card);
  const ready =
    scheduling.ready &&
    !state.pending &&
    !error &&
    face?.side === side &&
    state.renderedFace === face;

  async function perform(operation: () => Promise<unknown>, advance?: Rating | "bury") {
    if (actionPending.current) return;
    actionPending.current = true;
    update({ pending: true, rating: advance === "bury" ? undefined : advance, error: "" });
    let committed = false;
    try {
      await operation();
      if (advance) {
        committed = true;
        refresh();
      }
    } catch (e) {
      setAutoAdvance(false);
      update({ error: e instanceof Error ? e.message : "The study action failed." });
    } finally {
      if (!committed) {
        actionPending.current = false;
        update({ pending: false, rating: undefined });
      }
    }
  }
  const reveal = () => {
    if (ready && !answer) frame.current?.reveal();
  };
  const rate = (rating: Rating) => {
    if (ready && answer)
      void perform(() => request("gradeStudyCard", { id, turn: card.turn, rating }), rating);
  };
  const edit = () => {
    setAutoAdvance(false);
    void perform(() => request("editReviewNote", { id }));
  };
  const info = (position: "current" | "previous") => {
    setAutoAdvance(false);
    void perform(() => request("showStudyInfo", { id, position }));
  };
  const replay = () => frame.current?.replay();
  const advance = card.autoAdvance;
  useAutoAdvance({
    enabled: autoAdvance,
    ready,
    answer,
    seconds: (answer ? advance?.answerSeconds : advance?.questionSeconds) ?? 0,
    waitForAudio: advance?.waitForAudio ?? true,
    playing: state.playing,
    stop: () => setAutoAdvance(false),
    advance: () => {
      if (!answer) {
        if (advance?.questionAction === 1) update({ reminder: "Question time elapsed" });
        else reveal();
      } else if (advance?.answerAction === 4) update({ reminder: "Answer time elapsed" });
      else if (advance?.answerAction === 1) rate(1);
      else if (advance?.answerAction === 2) rate(3);
      else if (advance?.answerAction === 3) rate(2);
      else void perform(() => request("buryStudyCard", { id, turn: card.turn }), "bury");
    },
  });
  useStudyKeys((action) => {
    if (action === "autoAdvance") setAutoAdvance(!autoAdvance);
    else if (action === "current" || action === "previous") info(action);
    else if (action === "edit") edit();
    else if (action === "replay") replay();
    else if (action === "reveal") reveal();
    else rate(action);
  }, answer);

  return (
    <main className="study-review">
      <StudyHeader
        autoAdvance={autoAdvance}
        toggleAutoAdvance={() => setAutoAdvance(!autoAdvance)}
        answer={answer}
        card={card}
        busy={state.pending}
        edit={edit}
        end={() => void perform(() => request("endStudySession", { id }))}
        info={info}
      />
      {state.reminder && (
        <p role="status" className="mx-auto mt-3 text-control text-muted-foreground">
          {state.reminder}
        </p>
      )}
      <div
        className="study-stage"
        data-grouped={!!state.height || undefined}
        data-rendered={state.renderedFace?.side}
        style={{ "--study-height": state.height + "px" } as CSSProperties}
      >
        <div className="study-content">
          {face && result && (
            <AnkiCard
              scheduling={scheduling.scheduling}
              onSchedulingResult={(states) => void scheduling.accept(states)}
              onSchedulingError={scheduling.fail}
              ref={frame}
              title="Study card"
              frameUrl={result.frame}
              face={face}
              presentation="review"
              onAutoAdvance={() => setAutoAdvance(!autoAdvance)}
              onEdit={edit}
              onShowInfo={info}
              onFaceReady={(renderedFace) => update({ renderedFace })}
              onStudyHeight={(height) => update({ height })}
              onPlaybackState={(playing) => update({ playing })}
              onPlaybackError={(message) => {
                setAutoAdvance(false);
                update({ error: message });
              }}
              onReveal={(typed) => {
                if (ready && !answer) update({ typed, error: "", reminder: "" });
              }}
              onRate={rate}
            />
          )}
        </div>
        {(state.error || error || scheduling.error) && (
          <div className="px-3">
            <Alert variant="destructive">
              <AlertDescription>{state.error || error || scheduling.error}</AlertDescription>
            </Alert>
          </div>
        )}
        <StudyGrades
          answer={state.renderedFace?.side === "answer"}
          selected={state.rating}
          disabled={!ready}
          intervals={card.showIntervals && scheduling.ready ? scheduling.intervals : undefined}
          reveal={reveal}
          rate={rate}
          replay={
            face &&
            (face.audio[side].length ||
              (answer && face.replayQuestionOnAnswer && face.audio.question.length))
              ? replay
              : undefined
          }
        />
      </div>
    </main>
  );
}

export function StudyReview({ id }: { id: string }) {
  const [autoAdvance, setAutoAdvance] = useState(false);
  const { result, error, refresh } = useStudyQueue(id);
  if (error)
    return (
      <main className="p-5">
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
          <AlertAction>
            <Button size="xs" variant="secondary" onClick={refresh}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      </main>
    );
  if (!result?.card)
    return (
      <main className="p-5" role="status">
        {result ? "Review queue complete" : "Loading review…"}
      </main>
    );
  return (
    <StudyTurn
      autoAdvance={autoAdvance}
      setAutoAdvance={setAutoAdvance}
      key={result.card.presentation}
      id={id}
      card={result.card}
      revision={result.revision}
      refresh={refresh}
    />
  );
}
