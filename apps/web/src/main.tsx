import { Skeleton } from "@orbit/ui/components/ui/skeleton";

import { client, adapter } from "./components/sync/workspace-sync";
import { readResult, SyncProvider } from "@orbit/react-hooks";
import { preload, waitForPreload } from "./lib/preload";
import { AsyncContent } from "./lib/async-content";
import { trackAppearance } from "./lib/appearance";
import { trackWindowControls } from "./lib/window-controls";
import { prepareFace } from "./components/card-preview/use-preview-face";
import { readPreviewCursor } from "./components/card-preview/use-preview-navigation";
import { preloadLibrary } from "./components/workspace/library-query";
import { request } from "./lib/api";
import { createRoot } from "react-dom/client";
import "./styles.css";

function CardWindowLoading({ study }: { study: boolean }) {
  return (
    <main className={study ? "study-review" : "flex h-dvh flex-col bg-surface"}>
      <header
        className={
          study
            ? "study-review-header"
            : "preview-heading flex items-center gap-2 border-b border-line py-2 pr-4 pl-[calc(var(--window-controls-width,0px)+16px)]"
        }
      >
        <Skeleton className="h-5 w-32" />
        <Skeleton className="ml-auto h-5 w-14" />
      </header>
      <div className="min-h-0 flex-1">
        <div
          role="status"
          aria-label="Loading card"
          className="flex h-full flex-col items-center justify-center gap-3"
        >
          <Skeleton className="h-5 w-2/3 max-w-96" />
          <Skeleton className="h-5 w-1/3 max-w-48" />
        </div>
      </div>
      <footer
        className={study ? "study-response" : "flex justify-end border-t border-line px-3 py-2"}
      >
        <Skeleton className="h-8 w-24" />
      </footer>
    </main>
  );
}

async function openWindow() {
  if (location.pathname === "/study-review") {
    const id = new URLSearchParams(location.search).get("id") ?? "";
    const initial = preload(readResult(request("studyQueue", { id })));
    const module = import("./components/study-review/study-review");
    const { data } = await initial;
    const initialFace = data ? prepareFace(data.cardId) : undefined;
    const [{ StudyReview }] = await Promise.all([module, initialFace]);
    return <StudyReview id={id} initial={initial} initialFace={initialFace} />;
  }
  if (location.pathname === "/review-summary") {
    const { ReviewSummaryScreen } = await import("./components/review-summary/review-summary");
    return <ReviewSummaryScreen />;
  }
  const position = location.pathname.split("/review-info/")[1];
  if (position === "previous" || position === "current") {
    const { ReviewCardInformation } =
      await import("./components/card-info/review-card-information");
    // The main window owns transfers. Give this window access to local
    // conflict commands without starting a second network session.
    return (
      <SyncProvider client={client}>
        <ReviewCardInformation position={position} />
      </SyncProvider>
    );
  }
  const preview = location.pathname.match(/^\/card-preview\/([1-9]\d*)$/);
  if (preview) {
    const preferences = preload(readResult(request("previewPreferences", {})));
    const module = import("./components/card-preview/card-preview");
    const { data } = await preferences;
    const initialFace = prepareFace(Number(preview[1]), data?.backOnly);
    // Let the preview controls mount even if the face is slow. The inner
    // boundary owns that wait, with Show back disabled until the card arrives.
    const [{ CardPreview }] = await Promise.all([module, waitForPreload(initialFace, 32)]);
    return (
      <CardPreview
        preferences={preferences}
        initialFace={initialFace}
        cardId={Number(preview[1])}
        cursor={readPreviewCursor(new URLSearchParams(location.search))}
      />
    );
  }

  // Start the collection read while the workspace code is loading.
  const pause = window.orbitAccount?.paused().catch(() => true);
  const initial = preloadLibrary(client);
  const { Workspace } = await import("./components/workspace/workspace");
  // Electron keeps the window hidden until the library is usable. Give the
  // parallel read a chance to settle before committing a fallback offscreen.
  if (window.orbitQuit) await waitForPreload(initial.ready, 180);
  // Restore the profile preference before either transfer loop can start.
  if (pause) client.setPaused(await pause);
  return (
    <SyncProvider client={client} adapter={adapter}>
      <Workspace initial={initial} />
    </SyncProvider>
  );
}

trackAppearance(location.pathname !== "/");
trackWindowControls();
const root = createRoot(document.getElementById("root")!);
const study = location.pathname === "/study-review";
// Let a prepared Electron reviewer wait for activation without mounting
// a fallback, reading the queue or starting the review timer.
if (study && !new URLSearchParams(location.search).has("id")) {
  void import("./components/study-review/study-review").catch(() => {});
  void Promise.all([import("@orbit/anki-renderer"), request("templateFrame", {})])
    .then(([renderer, url]) => renderer.prepareReviewFrame(url))
    .catch(() => {}); // Opening a card still performs the authoritative read.
  window.addEventListener("orbit:study-start", renderWindow, { once: true });
} else renderWindow();

function renderWindow() {
  const view = preload(
    openWindow().catch(() => (
      <main className="loading" role="alert">
        Orbit couldn’t load this window. Reopen it to try again.
      </main>
    )),
  );
  if (study || location.pathname.startsWith("/card-preview/")) {
    void waitForPreload(view, 180).then(() =>
      root.render(
        <AsyncContent source={view} fallback={<CardWindowLoading study={study} />}>
          {(windowView) => windowView}
        </AsyncContent>,
      ),
    );
  } else void view.then((windowView) => root.render(windowView));
}
