import type { AudioVideoTag, RenderedFace } from "@orbit/anki-renderer/types";

function identity(tag: AudioVideoTag) {
  return JSON.stringify(
    tag.kind === "file"
      ? [tag.kind, tag.filename]
      : [tag.kind, tag.text, tag.lang, tag.voices, tag.speed, tag.args],
  );
}

/** Anki back-only autoplay: retain all front tags, then answer tags absent from the front. */
export function withPreviewAutoplay(face: RenderedFace, backOnly: boolean): RenderedFace {
  if (!backOnly || face.side !== "answer") return face;
  const front = new Set(face.audio.question.map(identity));
  return {
    ...face,
    autoplaySequence: [
      ...face.audio.question.map((_, index) => ({ side: "question" as const, index })),
      ...face.audio.answer.flatMap((tag, index) =>
        front.has(identity(tag)) ? [] : [{ side: "answer" as const, index }],
      ),
    ],
  };
}
