import { useBroadcast } from "../../lib/use-broadcast";
import { useState } from "react";
import { handoffMessages, useReviewHandoff, type ReviewHandoff } from "@orbit/study-sync/react";

// On desktop the summary is a separate window with no network session.
// Its first message asks the main window for the current value. The main
// window also sends updates, including a null when the queue drains.
//
//   main window (owns sync)  <--- request ---  new summary window
//                           --- reason ---->  render local copy
//   echo arrives            --- null ------>  remove notice
//
// Only a reason crosses this same-origin channel. Keep card content,
// counts, identifiers and sync credentials inside the owning window.
const channelName = "orbit:review-handoff";

export function PublishReviewHandoff() {
  const reason = useReviewHandoff();
  useBroadcast(
    channelName,
    (message, channel) => {
      if (message === "request") channel.postMessage(reason);
    },
    reason,
  );
  return null;
}

export function DesktopHandoff() {
  const [reason, setReason] = useState<ReviewHandoff>(null);
  useBroadcast(
    channelName,
    (data) => {
      if (data === null || (typeof data === "string" && Object.hasOwn(handoffMessages, data)))
        setReason(data as ReviewHandoff);
    },
    "request",
  );
  return <HandoffNotice reason={reason} />;
}

export function BrowserHandoff() {
  return <HandoffNotice reason={useReviewHandoff()} />;
}

interface HandoffNoticeProps {
  /** Explanation for the current state. */
  reason: ReviewHandoff;
}

export function HandoffNotice({ reason }: HandoffNoticeProps) {
  return (
    reason && (
      <p role="status" className="text-center text-sm text-muted-foreground">
        {handoffMessages[reason]}
      </p>
    )
  );
}
