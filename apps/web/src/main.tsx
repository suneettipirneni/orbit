import { trackAppearance } from "./lib/appearance";
import { trackWindowControls } from "./lib/window-controls";
import { readPreviewCursor } from "./components/card-preview/use-preview-navigation";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { Workspace } from "./components/workspace/workspace";
import { ReviewSummaryScreen } from "./components/review-summary/review-summary";
import { StudyReview } from "./components/study-review/study-review";
import { CardPreview } from "./components/card-preview/card-preview";
import { ReviewCardInformation } from "./components/card-info/review-card-information";
const position = location.pathname.split("/review-info/")[1];
const preview = location.pathname.match(/^\/card-preview\/([1-9]\d*)$/);
trackAppearance(location.pathname !== "/");
trackWindowControls();
createRoot(document.getElementById("root")!).render(
  location.pathname === "/study-review" ? (
    <StudyReview id={new URLSearchParams(location.search).get("id") ?? ""} />
  ) : location.pathname === "/review-summary" ? (
    <ReviewSummaryScreen />
  ) : position === "previous" || position === "current" ? (
    <ReviewCardInformation position={position} />
  ) : preview ? (
    <CardPreview
      cardId={Number(preview[1])}
      cursor={readPreviewCursor(new URLSearchParams(location.search))}
    />
  ) : (
    <Workspace />
  ),
);
