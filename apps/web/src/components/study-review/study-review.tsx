import type { BrowserReview } from "./web-review";
import { Alert, AlertAction, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { useEffect, useState } from "react";
import { useStudyQueue, type InitialFace, type InitialQueue } from "./use-study-queue";

import { StudyTurn } from "./study-turn";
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
