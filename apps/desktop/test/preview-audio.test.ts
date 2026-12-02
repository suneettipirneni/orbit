import assert from "node:assert/strict";
import test from "node:test";
import type { RenderedFace, AudioVideoTag } from "@orbit/anki-renderer/types";
import { withPreviewAutoplay } from "../../web/src/components/card-preview/preview-audio.ts";
const file = (filename: string): AudioVideoTag => ({ kind: "file", filename });
const speech: AudioVideoTag = {
  kind: "tts",
  text: "Hello",
  lang: "en",
  voices: ["Alex"],
  speed: 1,
  args: [],
};
function face(question: AudioVideoTag[], answer: AudioVideoTag[]): RenderedFace {
  return {
    cardId: 1,
    side: "answer",
    html: "",
    bodyClass: "",
    night: false,
    autoplay: true,
    replayQuestionOnAnswer: false,
    audio: { question, answer },
  };
}
test("back-only autoplay preserves front duplicates and excludes only answer tags present on the front", () => {
  const original = face(
    [file("a.mp3"), file("a.mp3"), speech],
    [file("b.mp3"), file("a.mp3"), { ...speech }, file("b.mp3"), { ...speech, speed: 2 }],
  );
  const result = withPreviewAutoplay(original, true);
  assert.deepEqual(result.autoplaySequence, [
    { side: "question", index: 0 },
    { side: "question", index: 1 },
    { side: "question", index: 2 },
    { side: "answer", index: 0 },
    { side: "answer", index: 3 },
    { side: "answer", index: 4 },
  ]);
  assert.equal(result.audio, original.audio, "inline playback indices remain unchanged");
  assert.equal(original.autoplaySequence, undefined);
});
test("ordinary preview keeps its original playback policy, including disabled autoplay", () => {
  const original = face([], [file("b.mp3")]);
  assert.equal(withPreviewAutoplay(original, false), original);
  const question = { ...original, side: "question" as const };
  assert.equal(withPreviewAutoplay(question, true), question);
  assert.equal(withPreviewAutoplay({ ...original, autoplay: false }, true).autoplay, false);
  assert.deepEqual(withPreviewAutoplay(face([], []), true).autoplaySequence, []);
});
