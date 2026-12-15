import type { BrowserReview } from "./web-review";
import type { WebStudy } from "@orbit/contracts/study-review";
import { ratingPressMs, reviewChange, submitGrade } from "@orbit/contracts/study-review";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";

import { useButtonAction } from "@orbit/react-hooks";
import { useStudyScheduling } from "./use-study-scheduling";
import { Alert, AlertAction, AlertDescription } from "@orbit/ui/components/ui/alert";
import { AnkiCard, type AnkiCardHandle, type RenderedFace } from "@orbit/anki-renderer";
import { Button } from "@orbit/ui/button";
import { useEffect, useOptimistic, useReducer, useRef, useState, type CSSProperties } from "react";
import { request } from "../../lib/api";
import { usePreviewFace } from "../card-preview/use-preview-face";
import { StudyGrades, type Rating } from "./study-grades";
import { StudyHeader } from "./study-header";
import { useStudyKeys } from "./use-study-keys";
import {
  useStudyQueue,
  type InitialFace,
  type InitialQueue,
  type StudyCard,
} from "./use-study-queue";

import { useAutoAdvance } from "./use-auto-advance";
import { useReviewMedia } from "../sync/review-media";

interface TurnState {
  playing: boolean;
  playbackError?: string;
  reminder: string;
  typed?: string;
  renderedFace?: RenderedFace;
  committed?: Rating | "bury";
  error: string;
  height: number;
  revealHeight?: number;
}

function StudyTurn({
  web,
  next,
  id,
  card,
  revision,
  retiring,
  release,
  resume,
  initialFace,
  autoAdvance,
  setAutoAdvance,
}: {
  web?: BrowserReview;
  next: ReturnType<typeof useStudyQueue>["advance"];
  id: string;
  card: StudyCard;
  revision: number;
  retiring: boolean;
  release?: (revision: number) => void;
  resume: () => Promise<void>;
  initialFace: InitialFace;
  autoAdvance: boolean;
  setAutoAdvance: (value: boolean) => void;
}) {
  const [state, update] = useReducer(
    (s: TurnState, change: Partial<TurnState>) => ({ ...s, ...change }),
    { error: "", height: 0, playing: false, reminder: "" },
  );
  const frame = useRef<AnkiCardHandle>(null);
  const { pending, run } = useButtonAction();
  const [selection, selectRating] = useOptimistic<Rating | undefined>(
    state.committed === "bury" ? undefined : state.committed,
  );
  const change = card.change && reviewChange[card.change];
  const busy = retiring || pending || !!state.committed;
  const answer = state.typed !== undefined;
  const side = answer ? "answer" : "question";
  const {
    result: preview,
    questionFace,
    source,
    error,
    face,
  } = usePreviewFace(card.cardId, side, state.typed ?? "", revision, initialFace);
  const media = useReviewMedia(frame, questionFace, face);
  // The frame reports its new height before it reports the answer ready. Keep
  // the old controls at their question position until both can change together.
  const height = state.revealHeight ?? state.height;
  const scheduling = useStudyScheduling(id, card);
  const ready =
    !change &&
    scheduling.ready &&
    !busy &&
    !error &&
    face?.side === side &&
    state.renderedFace === face;

  function perform(
    operation: (signal: AbortSignal) => Promise<WebStudy | null>,
    advance?: Rating | "bury",
  ) {
    if (retiring || state.committed || change) return;
    return run(async (signal) => {
      if (advance && advance !== "bury") selectRating(advance);
      update({ error: "" });
      try {
        // Electron delivers its prepared turn via IPC. In a browser
        // the local command response carries the same presentation.
        if (web && advance)
          await next({
            submit: () => web.submit(() => operation(signal)),
            signal,
            finish: web.finish,
          });
        else await operation(signal);
        if (advance && !signal.aborted) update({ committed: advance });
      } catch (e) {
        if (signal.aborted) return;
        setAutoAdvance(false);
        update({
          error: e instanceof Error ? e.message : "The study action failed.",
        });
      }
    });
  }
  function showAnswer(typed: string) {
    if (ready && !answer) update({ typed, revealHeight: state.height, error: "", reminder: "" });
  }
  const reveal = () => {
    if (!ready || answer) return;
    if (preview?.card.answer) showAnswer("");
    else frame.current?.reveal();
  };
  const rate = (rating: Rating) => {
    if (ready && answer)
      void perform(
        (signal) =>
          submitGrade(
            card.turn,
            (turn) =>
              request(
                "gradeStudyCard",
                {
                  id,
                  turn,
                  rating,
                  animateRating: window.matchMedia("(prefers-reduced-motion: no-preference)")
                    .matches,
                },
                signal,
              ),
            // If the host committed but its response was lost, read the
            // next question through the normal queue path exactly once.
            (turn) => request("studyGradeResult", { id, turn, rating }, signal),
          ),
        rating,
      );
  };
  const edit = () => {
    if (web || retiring) return;
    setAutoAdvance(false);
    void perform((signal) => request("editReviewNote", { id }, signal));
  };
  const info = (position: "current" | "previous") => {
    if (web || retiring) return;
    setAutoAdvance(false);
    void perform((signal) => request("showStudyInfo", { id, position }, signal));
  };
  // A clip can arrive after autoplay failed. A successful replay should
  // clear only the playback message, never an unrelated failed save.
  const reviewError =
    state.error || error || scheduling.error || (!media.warning && state.playbackError);
  const replay = () => frame.current?.replay();
  // Burying moves the card out of today's queue without a rating or
  // review log entry. The scheduler validates the same ticket as a grade.
  const bury = () => {
    if (ready)
      void perform((signal) => request("buryStudyCard", { id, turn: card.turn }, signal), "bury");
  };
  const advance = card.autoAdvance;
  useAutoAdvance({
    enabled: autoAdvance && !retiring,
    ready: ready && media.ready,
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
      else bury();
    },
  });
  const toggleAutoAdvance = () => {
    if (!retiring && !change) setAutoAdvance(!autoAdvance);
  };
  useStudyKeys(
    (action) => {
      if (change) return;
      if (action === "autoAdvance") setAutoAdvance(!autoAdvance);
      else if (action === "current" || action === "previous") info(action);
      else if (action === "edit") edit();
      else if (action === "replay") replay();
      else if (action === "reveal") reveal();
      else rate(action);
    },
    answer,
    !retiring && !release,
  );

  return (
    <main
      className="study-review"
      inert={retiring}
      data-retiring={retiring || undefined}
      data-responding={!!selection || (state.revealHeight !== undefined && !error) || undefined}
    >
      <StudyHeader
        autoAdvance={autoAdvance && !change}
        toggleAutoAdvance={toggleAutoAdvance}
        answer={answer}
        card={card}
        busy={busy || !!change}
        edit={web ? undefined : edit}
        end={() =>
          void perform(async (signal) => {
            await request("endStudySession", { id }, signal);
            if (!signal.aborted) web?.finish();
            return null;
          })
        }
        info={web ? undefined : info}
      />
      {!change && media.warning && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-b border-line px-3 py-2 text-control">
          <span role="status">
            {media.warning}
            {autoAdvance ? " Auto advance paused." : ""}
          </span>
          <Button size="sm" variant="outline" disabled={!ready} onClick={bury}>
            Bury until tomorrow
          </Button>
        </div>
      )}
      {state.reminder && (
        <p role="status" className="mx-auto mt-3 text-control text-muted-foreground">
          {state.reminder}
        </p>
      )}
      <div
        className="study-stage"
        data-grouped={!!height || undefined}
        data-rendered={state.renderedFace?.side}
        style={
          {
            "--study-height": height + "px",
            "--rating-press": ratingPressMs + "ms",
          } as CSSProperties
        }
      >
        <div className="study-content">
          <Read source={source} fallback={<CardFaceLoading />} failure={() => null}>
            {(result) => (
              <AnkiCard
                scheduling={scheduling.scheduling}
                onSchedulingResult={(states) => void scheduling.accept(states)}
                onSchedulingError={scheduling.fail}
                ref={frame}
                title="Study card"
                frameUrl={result.frame}
                face={face ?? result.card.face}
                presentation="review"
                onAutoAdvance={toggleAutoAdvance}
                onEdit={edit}
                onShowInfo={info}
                onFaceReady={(renderedFace) => {
                  if (retiring) return;
                  update({ renderedFace, revealHeight: undefined });
                  release?.(revision);
                  window.dispatchEvent(new Event("orbit:content"));
                }}
                onStudyHeight={(height) => update({ height })}
                onPlaybackState={(playing) =>
                  update(playing ? { playing, playbackError: undefined } : { playing })
                }
                onPlaybackError={(message) => {
                  if (retiring) return;
                  setAutoAdvance(false);
                  update({ playbackError: message });
                }}
                onReveal={showAnswer}
                onRate={rate}
              />
            )}
          </Read>
        </div>
        {!change && reviewError && (
          <div className="px-3">
            <Alert variant="destructive">
              <AlertDescription>{reviewError}</AlertDescription>
            </Alert>
          </div>
        )}
        {change ? (
          <footer className="study-response">
            <span role="status" className="text-control text-muted-foreground">
              {change.message}
            </span>
            <Button
              disabled={pending}
              onClick={() => {
                setAutoAdvance(false);
                void run(resume);
              }}
            >
              {change.action}
            </Button>
          </footer>
        ) : (
          <StudyGrades
            answer={state.renderedFace?.side === "answer"}
            selected={selection}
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
        )}
      </div>
    </main>
  );
}

export function StudyReview({
  web,
  id,
  initial,
  initialFace,
}: {
  web?: BrowserReview;
  id: string;
  initial: InitialQueue;
  initialFace: InitialFace;
}) {
  const [autoAdvance, setAutoAdvance] = useState(false);
  const { result, error, refresh, advance, release } = useStudyQueue(id, initial, initialFace);
  useEffect(() => {
    if (!result.card && !error) web?.finish();
  }, [web, result.card, error]);
  if (error)
    return (
      <main className="p-5">
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
          <AlertAction>
            {web && (
              <Button size="xs" variant="ghost" onClick={() => web.exit()}>
                Back to library
              </Button>
            )}
            <Button size="xs" variant="secondary" onClick={refresh}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      </main>
    );
  if (!result.card)
    return (
      <main className="p-5" role="status">
        Review queue complete
      </main>
    );
  return (
    <div className="study-stack">
      {/* Stable keys keep both sandboxes in their original DOM nodes.
          Reparenting a live iframe would restart its document and scripts. */}
      {[result.retiring, result].map(
        (turn) =>
          turn?.card && (
            <StudyTurn
              web={web}
              next={advance}
              autoAdvance={autoAdvance}
              setAutoAdvance={setAutoAdvance}
              key={turn.card.presentation}
              id={id}
              card={turn.card}
              revision={turn.revision}
              resume={refresh}
              initialFace={turn.initialFace}
              retiring={turn !== result}
              release={turn === result && result.retiring ? release : undefined}
            />
          ),
      )}
    </div>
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
