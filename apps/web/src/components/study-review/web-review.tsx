import type { Commands } from "@orbit/contracts";
import type { WebStudy } from "@orbit/contracts/study-review";
import { readResult } from "@orbit/react-hooks";
import { useMutation } from "@orbit/sync-client/react";
import { useEffect, useState } from "react";
import { request } from "../../lib/api";
import { preload } from "../../lib/preload";
import { prepareFace } from "../card-preview/use-preview-face";
import { ReviewSummaryScreen } from "../review-summary/review-summary";
import { StudyReview } from "./study-review";
import type { InitialFace, InitialQueue } from "./use-study-queue";

type Opening = { id: string; initial: InitialQueue; initialFace: InitialFace };
export interface BrowserReview {
  /** Submits the current form values. */
  submit: (operation: () => Promise<WebStudy | null>) => Promise<WebStudy | null>;
  /** Reports completion to the caller. */
  finish: () => void;
  /** Leaves the current view. */
  exit: () => void;
}

// The common path already has both faces. An interrupted preparation
// retries only the local read, never the grade that preceded it.
export async function openReview({ id, next }: WebStudy): Promise<Opening> {
  const initial = preload(
    readResult(
      next === undefined ? request("studyQueue", { id }) : Promise.resolve(next?.card ?? null),
    ),
  );
  const { data } = await initial;
  const initialFace = next
    ? preload(readResult(Promise.resolve(next.face)))
    : data
      ? prepareFace(data.cardId)
      : undefined;
  await initialFace;
  return { id, initial, initialFace };
}

interface WebReviewProps {
  /** Starting value before any local edits. */
  initial: Opening;
  /** Leaves the current view. */
  exit: (query?: string) => void;
}

function useReviewTitle(finished: boolean) {
  useEffect(() => {
    const original = document.title;
    document.title = finished ? "Orbit · Review summary" : "Orbit · Study";
    return () => {
      document.title = original;
    };
  }, [finished]);
}

export function WebReview({ initial, exit }: WebReviewProps) {
  const [opening, open] = useState(initial);
  const [finished, finish] = useState(false);
  useReviewTitle(finished);
  const mutation = useMutation((operation: () => Promise<WebStudy | null>) => operation(), {
    lane: "review",
  });
  const undo = useMutation(
    (input: Commands["reviewSummaryAction"]["input"]) => request("reviewSummaryAction", input),
    { lane: "review" },
  );

  if (finished)
    return (
      <ReviewSummaryScreen
        web={{
          id: opening.id,
          exit,
          async act(input) {
            // A later tab may already own the scheduler. Leaving the old
            // summary should still work if its ticket has expired.
            if (input.action === "close") {
              void request("reviewSummaryAction", input).catch(() => {});
              return exit();
            }
            const result =
              input.action === "undo"
                ? await undo.run(input)
                : await request("reviewSummaryAction", input);
            if (!result) return exit();
            if ("query" in result) return exit(result.query);
            open(await openReview(result));
            finish(false);
          },
        }}
      />
    );
  return (
    <StudyReview
      key={opening.id}
      {...opening}
      web={{
        submit: mutation.run,
        exit,
        finish: () => finish(true),
      }}
    />
  );
}
