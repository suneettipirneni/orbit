import assert from "node:assert/strict";
import test from "node:test";
import {
  appendMask,
  readMasks,
  replaceMask,
  moveBox,
} from "../../web/src/components/note-editor/occlusion/masks.ts";

test("text annotations preserve multiline content and cloze/HTML punctuation", () => {
  const text = "Moon: A\\B\n<phase> & label 日本語";
  const source = appendMask(
    "",
    "text",
    0,
    { x: 0.1, y: 0.2, w: 0.3, h: 0.1, text, fs: 0.04, scale: 1 },
    true,
  );
  const parsed = readMasks(source);
  assert.equal(parsed.other, 0);
  assert.deepEqual(parsed.ordinals, []);
  assert.equal(parsed.masks[0].text, text);
  assert.equal(parsed.masks[0].ordinal, 0);
  const moved = replaceMask(source, parsed.masks[0], moveBox(parsed.masks[0], 0.1, 0));
  assert.equal(readMasks(moved).masks[0].text, text);
  assert.equal(moved, source.replace("left=0.1", "left=0.2"));
});
test("legacy text imports keep omitted defaults and unknown properties when moved", () => {
  const source = "{{c0::image-occlusion:text:left=.1:top=.2:text=Hello:custom=kept}}";
  const mask = readMasks(source, { width: 800, height: 400 }).masks[0];
  assert.equal(mask.fs, 0.1);
  const moved = replaceMask(source, mask, moveBox(mask, 0.1, 0));
  assert.equal(moved, source.replace("left=.1", "left=0.2"));
});
