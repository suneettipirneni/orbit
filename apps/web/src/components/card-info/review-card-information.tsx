import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useEffect, useState } from "react";
import type { ReviewCardPosition } from "@orbit/contracts";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { CardInfoDetails } from "./card-info-details";

const load = async (position: ReviewCardPosition, signal?: AbortSignal) => ({
  card: await request("reviewCardInfo", { position }, signal),
  asOf: Date.now(),
});

function useReviewCardInfo(position: ReviewCardPosition) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener("orbit:refresh", refresh);
    return () => window.removeEventListener("orbit:refresh", refresh);
  }, []);
  return useBrowserDetails(load, position, revision);
}

export function ReviewCardInformation({ position }: { position: ReviewCardPosition }) {
  const { source } = useReviewCardInfo(position);
  const current = position === "current";
  return (
    <main className="flex h-dvh flex-col bg-surface">
      <header className="review-info-heading">
        <ScreenTitle>{current ? "Current card info" : "Previous card info"}</ScreenTitle>
      </header>
      <div className="card-information min-h-0 flex-1 overflow-auto px-3 py-2">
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
