import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@orbit/ui/components/ui/card";
import { Clock3, Layers2, Play, Undo2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { useReviewSummary } from "./use-review-summary";
import { SessionRatingRing } from "./session-rating-ring";
import { RatingDistribution } from "./rating-distribution";

function elapsed(seconds: number) {
  if (seconds < 1) return "<1s";
  const mins = Math.floor(seconds / 60);
  return mins ? mins + "m " + (seconds % 60) + "s" : seconds + "s";
}
export function ReviewSummaryScreen() {
  const { summary, pending, error, act } = useReviewSummary();
  if (!summary)
    return (
      <main className="p-5">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          <p role="status">Loading session…</p>
        )}
      </main>
    );
  const total = summary.ratings.reduce((sum, v) => sum + v, 0);
  return (
    <main className="study-complete">
      <header>
        <span>
          <Layers2 />
          {summary.deck}
        </span>
        <span title="Session duration">
          <Clock3 />
          {elapsed(summary.elapsedSeconds)}
        </span>
      </header>
      <div className="completion-body">
        <article className="w-full max-w-[460px]">
          <Card>
            <CardHeader>
              <div className="completion-heading">
                <SessionRatingRing ratings={summary.ratings} endedEarly={summary.endedEarly} />
                <div>
                  <CardTitle>
                    <h1>{summary.endedEarly ? "Session ended" : "Session complete"}</h1>
                  </CardTitle>
                  <CardDescription>
                    <p>
                      {total ? (
                        <>
                          {total} {total === 1 ? "answer" : "answers"} · {summary.uniqueCards}{" "}
                          {summary.uniqueCards === 1 ? "card" : "cards"}
                        </>
                      ) : (
                        "No cards graded"
                      )}
                    </p>
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            {total > 0 && (
              <CardContent>
                <RatingDistribution
                  ratings={summary.ratings}
                  pending={pending}
                  browse={(rating) => void act("browse", rating)}
                />
              </CardContent>
            )}
            {error && (
              <CardContent>
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              </CardContent>
            )}
            <CardFooter>
              <footer className="flex w-full flex-wrap items-center gap-2">
                {total > 0 && (
                  <Button
                    variant="outline"
                    disabled={pending || !summary.canUndo}
                    title={
                      summary.canUndo
                        ? undefined
                        : "The last collection change is no longer this rating."
                    }
                    onClick={() => void act("undo")}
                  >
                    <Undo2 />
                    Undo last rating
                  </Button>
                )}
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  <Button
                    autoFocus={!summary.endedEarly}
                    variant={summary.endedEarly ? "secondary" : "default"}
                    disabled={pending}
                    onClick={() => void act("close")}
                  >
                    Close window
                  </Button>
                  {summary.endedEarly && (
                    <Button autoFocus disabled={pending} onClick={() => void act("resume")}>
                      <Play />
                      Resume study
                    </Button>
                  )}
                </div>
              </footer>
            </CardFooter>
          </Card>
        </article>
      </div>
    </main>
  );
}
