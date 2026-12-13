import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { RenderedFace } from "../src/types.ts";

export async function verifyPreviewAutoplay(
  page: Page,
  base: RenderedFace,
  show: (face: RenderedFace, nativeAudio?: boolean, review?: boolean) => Promise<void>,
) {
  const frame = page.frameLocator('iframe[title="Flashcard"]');
  const qa = frame.locator("#qa");
  const question = [{ kind: "file" as const, filename: "front.wav" }];
  const answer = [
    question[0],
    { kind: "tts" as const, text: "Back", lang: "en", voices: [], speed: 1, args: [] },
  ];
  const sequence = [
    { side: "question" as const, index: 0 },
    { side: "answer" as const, index: 1 },
  ];
  // Review and preview own separate sandboxes. Install the probe on the
  // preview after it has replaced the active reviewer.
  await show({ ...base, autoplay: false, html: "<p>Preview ready</p>" }, false);
  await qa.getByText("Preview ready", { exact: true }).waitFor();
  // Observe the real sandbox bridge after React sends the face over MessageChannel.
  await qa.evaluate(() => {
    const win = window as unknown as {
      orbitPlayback: { play(tags: unknown[]): void };
      capturedAudio: unknown[][];
    };
    win.capturedAudio = [];
    win.orbitPlayback.play = (tags) => win.capturedAudio.push(tags);
  });
  let revision = 0;
  async function render(nativeAudio: boolean, options: Partial<RenderedFace> = {}) {
    const label = `Audio case ${++revision}`;
    await page.evaluate(() => {
      document.body.dataset.plays = "[]";
    });
    await qa.evaluate(() => {
      (window as unknown as { capturedAudio: unknown[][] }).capturedAudio = [];
    });
    await show(
      {
        ...base,
        side: "answer",
        html: `<p>${label}</p>`,
        audio: { question, answer },
        autoplay: true,
        replayQuestionOnAnswer: false,
        autoplaySequence: sequence,
        ...options,
      },
      nativeAudio,
    );
    await qa.getByText(label, { exact: true }).waitFor();
  }
  const captured = () =>
    qa.evaluate(() => (window as unknown as { capturedAudio: unknown[][] }).capturedAudio);
  await render(false);
  assert.deepEqual(await captured(), [[question[0], answer[1]]]);
  await qa.evaluate(() =>
    (window as unknown as { pycmd(command: string): void }).pycmd("play:a:0"),
  );
  assert.deepEqual(
    await captured(),
    [[question[0], answer[1]], [answer[0]]],
    "inline replay retains original answer indices",
  );
  await qa.getByText("Audio case 1", { exact: true }).click();
  await page.keyboard.press("r");
  assert.deepEqual(
    await captured(),
    [[question[0], answer[1]], [answer[0]], answer],
    "manual replay uses ordinary answer policy",
  );
  await render(false, { autoplay: false });
  assert.deepEqual(await captured(), []);
  await render(false, { autoplaySequence: undefined });
  assert.deepEqual(await captured(), [answer]);
  await render(false, { autoplaySequence: [] });
  assert.deepEqual(await captured(), [[]]);
  await render(true);
  await page.waitForFunction(() => JSON.parse(document.body.dataset.plays || "[]").length === 2);
  assert.deepEqual(await page.evaluate(() => JSON.parse(document.body.dataset.plays!)), [
    { tag: question[0], side: "question", index: 0 },
    { tag: answer[1], side: "answer", index: 1 },
  ]);
  await render(true, { autoplay: false });
  assert.deepEqual(await page.evaluate(() => JSON.parse(document.body.dataset.plays!)), []);
}
