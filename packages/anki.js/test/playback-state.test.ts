import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

const source = readFileSync(new URL("../frame/playback.js", import.meta.url), "utf8");
function fixture() {
  const media: Array<{ onended?: () => void; onerror?: () => void }> = [];
  const speech: Array<{ onend?: () => void; onerror?: (event: { error: string }) => void }> = [];
  const synthesis = {
    cancel() {},
    getVoices: () => [],
    speak: (utterance: (typeof speech)[number]) => speech.push(utterance),
  };
  const window = { speechSynthesis: synthesis } as unknown as {
    orbitPlayback: {
      play(
        tags: unknown[],
        error: (message: string) => void,
        state: (playing: boolean) => void,
      ): void;
      stop(): void;
    };
  };
  runInNewContext(source, {
    window,
    speechSynthesis: synthesis,
    SpeechSynthesisUtterance: class {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    },
    document: {
      getElementById: () => ({ appendChild() {} }),
      createElement: () => {
        const element = {
          onended: undefined as (() => void) | undefined,
          onerror: undefined as (() => void) | undefined,
          play: () => Promise.resolve(),
          pause() {},
          removeAttribute() {},
          load() {},
          remove() {},
        };
        media.push(element);
        return element;
      },
    },
  });
  const states: boolean[] = [],
    errors: string[] = [];
  const play = (tags: unknown[]) =>
    window.orbitPlayback.play(
      tags,
      (message) => errors.push(message),
      (state) => states.push(state),
    );
  return { play, stop: () => window.orbitPlayback.stop(), media, speech, states, errors };
}
const file = { kind: "file", filename: "sound.wav" };
const tts = { kind: "tts", text: "Hello", lang: "en", speed: 1, voices: [] };

test("playback stays active across file and speech entries and settles once", () => {
  const f = fixture();
  f.play([file, tts, file]);
  assert.deepEqual(f.states, [true]);
  const oldEnd = f.media[0].onended!,
    oldError = f.media[0].onerror!;
  oldEnd();
  oldEnd();
  oldError();
  assert.equal(f.speech.length, 1);
  assert.equal(f.errors.length, 0);
  f.speech[0].onend!();
  assert.equal(f.media.length, 2);
  assert.deepEqual(f.states, [true]);
  const finish = f.media[1].onended!;
  finish();
  finish();
  f.stop();
  assert.deepEqual(f.states, [true, false]);
});

test("replacement cancels the old sequence and ignores its late callbacks", () => {
  const f = fixture();
  f.play([file, tts]);
  const lateEnd = f.media[0].onended!,
    lateError = f.media[0].onerror!;
  f.play([tts]);
  lateEnd();
  lateError();
  assert.equal(f.speech.length, 1);
  assert.deepEqual(f.states, [true, false, true]);
  assert.deepEqual(f.errors, []);
  f.stop();
  assert.deepEqual(f.states, [true, false, true, false]);
});

test("file and speech failures settle playback rather than leaving it active", () => {
  for (const tag of [file, tts]) {
    const f = fixture();
    f.play([tag, file]);
    if (tag === file) f.media[0].onerror!();
    else f.speech[0].onerror!({ error: "synthesis-failed" });
    assert.deepEqual(f.states, [true, false]);
    assert.equal(f.errors.length, 1);
    assert.equal(f.media.length, tag === file ? 1 : 0);
  }
});

test("empty and unsupported sequences do not leave a pending playback state", () => {
  const f = fixture();
  f.play([]);
  assert.deepEqual(f.states, [false]);
  f.play([{ kind: "file", filename: "../invalid.wav" }]);
  assert.deepEqual(f.states, [false, true, false]);
  assert.equal(f.errors.length, 1);
});
