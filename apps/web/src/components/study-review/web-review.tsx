import type { Commands } from "@orbit/contracts";
import type { WebStudy } from "@orbit/contracts/study-review";
import { readResult, useMutation } from "@orbit/react-hooks";
import { useEffect, useState } from "react";
import { request } from "../../lib/api";
import { preload } from "../../lib/preload";
import { prepareFace } from "../card-preview/use-preview-face";
import { ReviewSummaryScreen } from "../review-summary/review-summary";
import { notifyReviewCommit } from "../sync/workspace-sync";
import { StudyReview } from "./study-review";
import type { InitialFace, InitialQueue } from "./use-study-queue";

type Opening = { id: string; initial: InitialQueue; initialFace: InitialFace };
export interface BrowserReview {
  submit: (operation: () => Promise<WebStudy | null>) => Promise<WebStudy | null>;
  finish: () => void;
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

export function WebReview({ initial, exit }: { initial: Opening; exit: (query?: string) => void }) {
  const [opening, open] = useState(initial);
  const [finished, finish] = useState(false);
  useEffect(() => {
    const original = document.title;
    document.title = finished ? "Orbit · Review summary" : "Orbit · Study";
    return () => {
      document.title = original;
    };
  }, [finished]);
  const mutation = useMutation((operation: () => Promise<WebStudy | null>) => operation(), {
    lane: "review",
    affects: ["review-progress"],
  });
  const undo = useMutation(
    (input: Commands["reviewSummaryAction"]["input"]) => request("reviewSummaryAction", input),
    { lane: "review", affects: ["review-progress"] },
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
            if (input.action === "undo") notifyReviewCommit();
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
        async submit(operation) {
          const receipt = await mutation.run(operation);
          notifyReviewCommit();
          return receipt;
        },
        exit,
        finish: () => finish(true),
      }}
    />
  );
}
