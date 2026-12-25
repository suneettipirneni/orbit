import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useRefreshRevision } from "../../lib/use-refresh-revision";
import type { ReviewCardPosition } from "@orbit/contracts";
import { Info } from "lucide-react";
import { request } from "../../lib/api";
import { CardInfoDetails } from "./card-info-details";

const load = async (position: ReviewCardPosition, signal?: AbortSignal) => ({
  card: await request("reviewCardInfo", { position }, signal),
  asOf: Date.now(),
});

function useReviewCardInfo(position: ReviewCardPosition) {
  const revision = useRefreshRevision();
  return useAsyncRead(load, position, revision);
}

interface ReviewCardInformationProps {
  /** Location within the current sequence. */
  position: ReviewCardPosition;
}

export function ReviewCardInformation({ position }: ReviewCardInformationProps) {
  const { source } = useReviewCardInfo(position);
  const current = position === "current";
  return (
    <main className="session-window">
      <header className="session-heading">
        <h1 className="flex items-center gap-2 text-sm font-medium">
          <Info className="size-4 text-muted-foreground" aria-hidden="true" />
          {current ? "Current card info" : "Previous card info"}
        </h1>
      </header>
      <div className="session-sheet card-information overflow-auto px-3 py-1">
        <Read
          source={source}
          fallback={<SkeletonRows aria-label="Loading card" rows={3} />}
          failure={(error) => (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        >
          {(snapshot) =>
            snapshot.card ? (
              <CardInfoDetails
                key={snapshot.card.id}
                card={snapshot.card}
                asOf={snapshot.asOf}
                detached
              />
            ) : (
              <p role="status" className="text-muted-foreground">
                {current ? "No current review card." : "No previous card in this session."}
              </p>
            )
          }
        </Read>
      </div>
    </main>
  );
}
