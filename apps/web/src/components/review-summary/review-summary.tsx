import { BrowserHandoff, DesktopHandoff } from "../sync/review-handoff";
import { retainedAnswerNotice } from "@orbit/contracts/study-review";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { OrbitPlanet } from "@orbit/ui/components/orbit-planet";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Play, Undo2 } from "lucide-react";
import { ReviewDeckMark } from "../deck-library/deck-mark";
import { Button } from "@orbit/ui/button";
import { useReviewSummary, type WebSummary } from "./use-review-summary";
import { SessionRatingRing } from "./session-rating-ring";
import { RatingDistribution } from "./rating-distribution";

function elapsed(seconds: number) {
  if (seconds < 1) return "<1s";
  const mins = Math.floor(seconds / 60);
  return mins ? mins + "m " + (seconds % 60) + "s" : seconds + "s";
}
interface ReviewSummaryScreenProps {
  /** Browser-specific controls supplied by the workspace. */
  web?: WebSummary;
}

export function ReviewSummaryScreen({ web }: ReviewSummaryScreenProps) {
  const { source, pending, error, act } = useReviewSummary(web);
  return (
    <Read
      source={source}
      fallback={<SkeletonRows aria-label="Loading session" rows={3} />}
      failure={(error) => (
        <main className="p-5">
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
          {web && (
            <Button className="mt-3" onClick={() => web.exit()}>
              Back to library
            </Button>
          )}
        </main>
      )}
    >
      {(summary) => {
        const total = summary.ratings.reduce((sum, v) => sum + v, 0);
        return (
          <main className="session-window study-complete">
            <header className="session-heading">
              <span className="study-deck">
                <ReviewDeckMark name={summary.deck} />
                <span className="truncate" title={summary.deck}>
                  {summary.deck.replaceAll("::", " / ")}
                </span>
              </span>
            </header>
            <div className="session-sheet completion-body">
              <article className="w-full max-w-[520px]">
                <div className="completion-heading">
                  {!summary.endedEarly && total > 0 ? (
                    <OrbitPlanet celebrate />
                  ) : (
                    <SessionRatingRing ratings={summary.ratings} endedEarly={summary.endedEarly} />
                  )}
                  <h1>{summary.endedEarly ? "Session ended" : "Session complete"}</h1>
                  {summary.retainedAnswers ? (
                    <p role="status" className="text-muted-foreground">
                      {retainedAnswerNotice(summary.retainedAnswers)}
                    </p>
                  ) : (
                    !total && <p className="text-muted-foreground">No cards graded</p>
                  )}
                  {web ? <BrowserHandoff /> : <DesktopHandoff />}
                </div>
                <dl className="session-totals">
                  <div>
                    <dt>Cards</dt>
                    <dd>{summary.uniqueCards.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Answers</dt>
                    <dd>{total.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Study time</dt>
                    <dd>{elapsed(summary.elapsedSeconds)}</dd>
                  </div>
                </dl>
                {total > 0 && (
                  <RatingDistribution
                    ratings={summary.ratings}
                    pending={pending}
                    browse={(rating) => act("browse", rating)}
                  />
                )}
                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <footer className="completion-actions">
                  {total > 0 && (
                    <Button
                      variant="ghost"
                      className="gap-2 pl-[11px]"
                      disabled={pending || !summary.canUndo}
                      title={
                        summary.canUndo
                          ? undefined
                          : "The last collection change is no longer this rating."
                      }
                      action={() => act("undo")}
                    >
                      <Undo2 />
                      Undo last rating
                    </Button>
                  )}
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      autoFocus={!summary.endedEarly}
                      variant={summary.endedEarly ? "secondary" : "default"}
                      disabled={pending}
                      action={() => act("close")}
                    >
                      {web ? "Back to library" : "Close window"}
                    </Button>
                    {summary.endedEarly && (
                      <Button autoFocus disabled={pending} action={() => act("resume")}>
                        <Play />
                        Resume study
                      </Button>
                    )}
                  </div>
                </footer>
              </article>
            </div>
          </main>
        );
      }}
    </Read>
  );
}
