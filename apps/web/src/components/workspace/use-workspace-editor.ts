import { useEffect, useEffectEvent, useState } from "react";
import type { NoteEditorTarget, ReviewEditTarget } from "@orbit/contracts";
import { request } from "../../lib/api";

type Target = NoteEditorTarget | "new";

export function useWorkspaceEditor(report: (message: string) => void) {
  const [open, setOpen] = useState<{ target: Target; review?: ReviewEditTarget }>();

  const reviewEdit = useEffectEvent((event: Event) => {
    const review = (event as CustomEvent<ReviewEditTarget>).detail;
    if (
      !review ||
      !Number.isSafeInteger(review.cardId) ||
      review.cardId <= 0 ||
      typeof review.sessionId !== "string" ||
      !/^[a-f0-9]{32}$/.test(review.sessionId)
    )
      return;
    if (
      open &&
      open.target !== "new" &&
      "cardId" in open.target &&
      open.target.cardId === review.cardId
    ) {
      setOpen({ ...open, review });
      return;
    }
    if (open || document.querySelector('[role="dialog"][data-open]')) {
      window.dispatchEvent(
        new CustomEvent("orbit:notice", {
          detail: {
            title: "Edit review note",
            message: "Finish the open dialog, then choose Edit note in the reviewer.",
          },
        }),
      );
      return;
    }
    setOpen({ target: { cardId: review.cardId }, review });
  });
  useEffect(() => {
    window.addEventListener("orbit:editReviewNote", reviewEdit);
    return () => window.removeEventListener("orbit:editReviewNote", reviewEdit);
  }, []);

  function close() {
    setOpen(undefined);
    if (open?.review)
      void request("returnToReview", open.review).catch((e: Error) => report(e.message));
  }
  return { editor: open?.target, setEditor: (target: Target) => setOpen({ target }), close };
}
