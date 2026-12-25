import type { BrowserReview } from "./web-review";
import type { WebStudy } from "@orbit/contracts/study-review";
import { ratingPressMs, reviewChange, submitGrade } from "@orbit/contracts/study-review";
import { CardFaceLoading } from "../card-preview/card-face-loading";
import { Read } from "../../lib/async-content";
import { useButtonAction } from "@orbit/react-hooks";
import { useStudyScheduling } from "./use-study-scheduling";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { AnkiCard, type AnkiCardHandle, type RenderedFace } from "@orbit/anki.js/react";
import { Button } from "@orbit/ui/button";
import { useOptimistic, useReducer, useRef, type CSSProperties } from "react";
import { request } from "../../lib/api";
import { usePreviewFace } from "../card-preview/use-preview-face";
import { StudyGrades, type Rating } from "./study-grades";
import { StudyHeader } from "./study-header";
import { useStudyKeys } from "./use-study-keys";
import { useStudyQueue, type InitialFace, type StudyCard } from "./use-study-queue";
import { useAutoAdvance } from "./use-auto-advance";
import { useReviewMedia } from "../sync/review-media";

interface TurnState {
  /** Whether media playback is active. */
  playing: boolean;
  /** Message shown when review audio fails. */
  playbackError?: string;
  /** Prompt displayed during the current review. */
  reminder: string;
  /** Answer text entered by the learner. */
  typed?: string;
  /** Side currently displayed by the renderer. */
  renderedFace?: RenderedFace;
  /** Changes accepted by the collection owner. */
  committed?: Rating | "bury";
  /** Failure to report for the current operation. */
  error: string;
  /** Vertical extent available for layout. */
  height: number;
  /** Card height captured just before revealing the answer. */
  revealHeight?: number;
}

interface StudyTurnProps {
  /** Browser-specific controls supplied by the workspace. */
  web?: BrowserReview;
  /** Advances the queue after the current answer. */
  next: ReturnType<typeof useStudyQueue>["advance"];
  /** Identifier for this study turn. */
  id: string;
  /** Card being displayed or edited. */
  card: StudyCard;
  /** Version used to detect changes to the study turn. */
  revision: number;
  /** Whether the outgoing card is leaving the stack. */
  retiring: boolean;
  /** Releases the resources held for this transfer. */
  release?: (revision: number) => void;
  /** Resumes the paused review session. */
  resume: () => Promise<void>;
  /** Face supplied when the view opens. */
  initialFace: InitialFace;
  /** Whether timed review actions are enabled. */
  autoAdvance: boolean;
  /** Updates the auto advance for this view. */
  setAutoAdvance: (value: boolean) => void;
}

export function StudyTurn({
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
}: StudyTurnProps) {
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
      className="session-window study-review"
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
        replay={
          !change &&
          face &&
          (face.audio[side].length ||
            (answer && face.replayQuestionOnAnswer && face.audio.question.length))
            ? replay
            : undefined
        }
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
        className="session-sheet study-stage"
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
          />
        )}
      </div>
    </main>
  );
}
