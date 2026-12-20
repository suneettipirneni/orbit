import { readResult, useAsyncRead } from "@orbit/react-hooks";
import { preload } from "../../lib/preload";
import { request } from "../../lib/api";

async function loadFace(
  cardId: number,
  side: "question" | "answer",
  typedAnswer: string,
  signal?: AbortSignal,
) {
  const [frame, card] = await Promise.all([
    request("templateFrame", {}, signal),
    request(
      "previewFace",
      { cardId, side, typedAnswer, includeAnswer: side === "question" },
      signal,
    ),
  ]);
  return { id: cardId, frame, card };
}

export function prepareFace(id: number, backOnly = false, signal?: AbortSignal) {
  return preload(readResult(loadFace(id, backOnly ? "answer" : "question", "", signal)));
}

function loadQuestion(id: number, signal: AbortSignal) {
  return loadFace(id, "question", "", signal);
}
function loadBack(id: number, signal: AbortSignal) {
  return loadFace(id, "answer", "", signal);
}
function loadAnswer([id, typedAnswer]: readonly [number, string], signal: AbortSignal) {
  return loadFace(id, "answer", typedAnswer, signal);
}
export function usePreviewFace(
  cardId: number,
  side: "question" | "answer",
  typedAnswer: string,
  revision = 0,
  initial?: ReturnType<typeof prepareFace>,
  backOnly = false,
) {
  const primary = useAsyncRead(backOnly ? loadBack : loadQuestion, cardId, revision, {
    keepPrevious: "sameKey",
    initial,
  });
  const question = primary.data;
  const useBack = side === "answer" && !backOnly;
  const paired = useBack && question?.card.answer;
  // Typed answers depend on live input. Key that read to the exact question
  // so edits, navigation and scheduler refreshes cannot reuse a comparison.
  const compare = useBack && !!question && !paired && question.card.face.side === "question";
  const answer = useAsyncRead(loadAnswer, [cardId, typedAnswer] as const, question, {
    enabled: compare,
  });
  const active = compare && (answer.data || answer.error) ? answer : primary;
  const face = paired || active.data?.card.face;
  return {
    questionFace: question?.card.face,
    result: active.data,
    source: active.source,
    error: active.error,
    face,
  };
}
