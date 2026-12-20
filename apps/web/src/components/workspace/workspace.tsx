import { PublishReviewHandoff } from "../sync/review-handoff";
import { Skeleton, SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { DesktopExit } from "./desktop-exit";
import { useEffect, useSyncExternalStore, Activity, Suspense } from "react";
import { Button } from "@orbit/ui/button";
import type { LibraryQuery } from "./library-query";
import { DeckCovers } from "../deck-library/deck-mark";
import { useLibrary } from "./use-library";
import { useWebStudy } from "../study-review/use-web-study";

import { ProfileWorkspace } from "./profile-workspace";
export function CollectionLoading() {
  return (
    <main
      role="status"
      aria-label="Opening collection"
      className="flex h-dvh overflow-hidden bg-surface"
    >
      <aside aria-hidden="true" className="hidden w-56 shrink-0 border-r bg-chrome pt-12 sm:block">
        <SkeletonRows rows={6} className="gap-5" />
      </aside>
      <div className="min-w-0 flex-1 space-y-6 px-5 pt-14">
        <Skeleton className="h-6 w-36" />
        <div className="flex gap-4">
          <Skeleton className="h-16 flex-1" />
          <Skeleton className="h-16 flex-1" />
          <Skeleton className="h-16 flex-1" />
        </div>
        <SkeletonRows rows={6} className="gap-6 border-t px-0" />
      </div>
    </main>
  );
}

interface WorkspaceProps {
  /** Starting value before any local edits. */
  initial: LibraryQuery;
}

export function Workspace({ initial }: WorkspaceProps) {
  // Show progress immediately on a slow open. Subscribe to the first local
  // snapshot so a fast one can paint without waiting for a Suspense retry.
  // The query also publishes a value on failure to mount the Retry screen.
  const ready = useSyncExternalStore(initial.subscribe, () => initial.hasValue);
  return (
    <>
      <DesktopExit />
      {window.orbitQuit && <PublishReviewHandoff />}
      <Suspense fallback={<CollectionLoading />}>
        {ready ? <OpenWorkspace initial={initial} /> : <CollectionLoading />}
      </Suspense>
    </>
  );
}

function useWorkspaceReady() {
  useEffect(() => {
    performance.mark("orbit:library-ready");
    window.dispatchEvent(new Event("orbit:content"));
  }, []);
}

export function OpenWorkspace({ initial }: WorkspaceProps) {
  const library = useLibrary(initial);
  const review = useWebStudy(library.setError);
  useWorkspaceReady();
  if (!library.data)
    return (
      <main className="loading">
        {library.error}
        <Button action={library.refresh}>Retry</Button>
      </main>
    );
  return (
    <DeckCovers entries={library.data.deckCovers}>
      <Activity mode={review.screen ? "hidden" : "visible"}>
        <ProfileWorkspace
          key={library.data.profile}
          {...library}
          data={library.data}
          startStudy={review.start}
        />
      </Activity>
      {review.screen}
    </DeckCovers>
  );
}
