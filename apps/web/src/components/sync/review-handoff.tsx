import { useEffect, useState } from "react";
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
  useEffect(() => {
    const channel = new BroadcastChannel(channelName);
    const publish = () => channel.postMessage(reason);
    channel.onmessage = ({ data }) => {
      if (data === "request") publish();
    };
    publish();
    return () => channel.close();
  }, [reason]);
  return null;
}

export function DesktopHandoff() {
  const [reason, setReason] = useState<ReviewHandoff>(null);
  useEffect(() => {
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = ({ data }) => {
      if (data === null || (typeof data === "string" && Object.hasOwn(handoffMessages, data)))
        setReason(data);
    };
    channel.postMessage("request");
    return () => channel.close();
  }, []);
  return <HandoffNotice reason={reason} />;
}

export function BrowserHandoff() {
  return <HandoffNotice reason={useReviewHandoff()} />;
}

function HandoffNotice({ reason }: { reason: ReviewHandoff }) {
  return (
    reason && (
      <p role="status" className="text-center text-sm text-muted-foreground">
        {handoffMessages[reason]}
      </p>
    )
  );
}
