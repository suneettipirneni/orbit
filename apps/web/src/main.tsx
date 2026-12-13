import { Skeleton } from "@orbit/ui/components/ui/skeleton";

import { readResult } from "@orbit/react-hooks";
import { AsyncContent } from "./lib/async-content";
import { trackAppearance } from "./lib/appearance";
import { trackWindowControls } from "./lib/window-controls";
import { readPreviewCursor } from "./components/card-preview/use-preview-navigation";
import { getLibrary, request } from "./lib/api";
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
    const initial = readResult(request("studyQueue", { id }));
    const { StudyReview } = await import("./components/study-review/study-review");
    return <StudyReview id={id} initial={initial} />;
  }
  if (location.pathname === "/review-summary") {
    const { ReviewSummaryScreen } = await import("./components/review-summary/review-summary");
    return <ReviewSummaryScreen />;
  }
  const position = location.pathname.split("/review-info/")[1];
  if (position === "previous" || position === "current") {
    const { ReviewCardInformation } =
      await import("./components/card-info/review-card-information");
    return <ReviewCardInformation position={position} />;
  }
  const preview = location.pathname.match(/^\/card-preview\/([1-9]\d*)$/);
  if (preview) {
    const preferences = readResult(request("previewPreferences", {}));
    const { CardPreview } = await import("./components/card-preview/card-preview");
    return (
      <CardPreview
        preferences={preferences}
        cardId={Number(preview[1])}
        cursor={readPreviewCursor(new URLSearchParams(location.search))}
      />
    );
  }

  // Start the collection read while the workspace code is loading.
  const initial = getLibrary();
  const { Workspace } = await import("./components/workspace/workspace");
  return <Workspace initial={initial} />;
}

trackAppearance(location.pathname !== "/");
trackWindowControls();
const root = createRoot(document.getElementById("root")!);
const study = location.pathname === "/study-review";
const view = openWindow().catch(() => (
  <main className="loading" role="alert">
    Orbit couldn’t load this window. Reopen it to try again.
  </main>
));
if (study || location.pathname.startsWith("/card-preview/")) {
  root.render(
    <AsyncContent source={view} fallback={<CardWindowLoading study={study} />}>
      {(windowView) => windowView}
    </AsyncContent>,
  );
} else void view.then((windowView) => root.render(windowView));
