import assert from "node:assert/strict";
import test from "node:test";
import {
  appendMask,
  moveBox,
  readMasks,
  replaceMask,
  resizeBox,
  resizeRotatedBox,
  setCovered,
} from "../../web/src/components/note-editor/occlusion/masks.ts";

test("geometry changes preserve surrounding markup, precision and escaped Anki properties", () => {
  const imported = "{{c2,3::image-occlusion:polygon:points=0,0 1,1 0,1}}<br>";
  const rectangle = String.raw`{{c2::image-occlusion:rect:label=Test\:left=unchanged:left=0.1:top=0.123456:width=0.22:height=0.18}}`;
  const source = imported + rectangle + "<br>suffix";
  const { masks, other, ordinals } = readMasks(source);
  assert.equal(other, 0);
  assert.equal(masks.length, 2);
  assert.deepEqual(ordinals, [2, 3]);
  assert.equal(
    replaceMask(source, masks[1], moveBox(masks[1], 0.2, 0)),
    source.replace(":left=0.1:", ":left=0.3:"),
  );
  assert.equal(replaceMask(source, masks[1]), imported + "suffix");
});

test("ellipses use Anki radii, respect image bounds and support grouping and inactive coverage", () => {
  const box = { x: 0.5, y: 0.2, w: 0.25, h: 0.5 };
  const source = appendMask(appendMask("", "ellipse", 1, box, true), "rect", 1, box, false);
  const parsed = readMasks(source);
  assert.equal(parsed.covered, 1);
  assert.deepEqual(parsed.ordinals, [1]);
  assert.match(source, /rx=0.125:ry=0.25/);
  assert.equal(moveBox(parsed.masks[0], 3, 0).x, 0.75);
  assert.equal(resizeBox(parsed.masks[0], 3, 0).w, 0.5);
  assert.equal(readMasks(setCovered(source, true)).covered, 2);
  assert.equal(readMasks(setCovered(source, false)).covered, 0);
});

test("rotated imports use Anki angle steps and retain untouched properties", () => {
  for (const shape of ["rect", "ellipse"] as const) {
    const size = shape === "rect" ? "width=.2:height=.1" : "rx=.1:ry=.05";
    const source = `prefix{{c4::image-occlusion:${shape}:left=.3:top=.2:${size}:angle=1250:fill=#abc:oi=1}}suffix`;
    const { masks, other } = readMasks(source);
    assert.equal(other, 0);
    assert.equal(masks[0].angle, 45);
    assert.equal(replaceMask(source, masks[0], masks[0]), source);
    const rotated = replaceMask(source, masks[0], { ...masks[0], angle: -90 });
    assert.equal(rotated, source.replace("angle=1250", "angle=-2500"));
    const moved = replaceMask(
      rotated,
      readMasks(rotated).masks[0],
      moveBox(readMasks(rotated).masks[0], 0.1, 0),
    );
    assert.match(moved, /angle=-2500:fill=#abc:oi=1/);
    assert.equal(readMasks(moved).masks[0].angle, -90);
  }
});

test("rotated resize projects pixel movement on a non-square image", () => {
  const box = { x: 0.3, y: 0.2, w: 0.2, h: 0.1, angle: 90 };
  const vertical = resizeRotatedBox(box, 0, 0.1, 800, 400);
  assert.ok(Math.abs(vertical.w - 0.25) < 1e-10);
  assert.ok(Math.abs(vertical.h - 0.1) < 1e-10);
  const horizontal = resizeRotatedBox(box, -0.05, 0, 800, 400);
  assert.ok(Math.abs(horizontal.w - 0.2) < 1e-10);
  assert.ok(Math.abs(horizontal.h - 0.2) < 1e-10);
  assert.equal(horizontal.angle, 90);
});

test("imported polygon offsets survive movement and scale correctly on resize", () => {
  const source =
    "{{c3::image-occlusion:polygon:left=.2:top=.3:points=.4,.5 .8,.5 .6,.6 .8,.9 .4,.9:fill=#abc:oi=1}}";
  const mask = readMasks(source).masks[0];
  assert.equal(mask.shape, "polygon");
  assert.equal(mask.points?.length, 5);
  assert.ok(Math.abs(mask.w - 0.4) < 1e-10);
  assert.equal(replaceMask(source, mask, mask), source);
  const moved = replaceMask(source, mask, moveBox(mask, 0.1, 0));
  assert.equal(moved, source.replace("left=.2", "left=0.3"));
  const resized = replaceMask(source, mask, resizeBox(mask, 0.2, -0.2));
  assert.match(resized, /points=0,0 0.6,0 0.3,0.05 0.6,0.2 0,0.2/);
  assert.match(resized, /fill=#abc:oi=1/);
  assert.equal(readMasks(resized).other, 0);
});

test("shared-card masks preserve every ordinal during editing and coverage changes", () => {
  const source = "{{c1,3,5::image-occlusion:rect:left=.1:top=.2:width=.2:height=.3:custom=kept}}";
  const mask = readMasks(source).masks[0];
  assert.deepEqual(mask.ordinals, [1, 3, 5]);
  const moved = replaceMask(source, mask, moveBox(mask, 0.1, 0.1));
  assert.match(moved, /^\{\{c1,3,5::/);
  assert.deepEqual(readMasks(setCovered(moved, true)).ordinals, [1, 3, 5]);
  assert.match(moved, /custom=kept/);
});

test("card reassignment changes only the cloze prefix and rejects invalid assignments", async () => {
  const { assignMask } = await import("../../web/src/components/note-editor/occlusion/masks.ts");
  const source =
    "prefix{{c1::image-occlusion:rect:left=.1:top=.2:width=.2:height=.3:custom=kept}}suffix";
  const mask = readMasks(source).masks[0];
  assert.equal(assignMask(source, mask, [3, 1, 3]), source.replace("c1::", "c1,3::"));
  assert.equal(assignMask(source, mask, [0]), source.replace("c1::", "c0::"));
  for (const invalid of [[], [-1], [0.5], [65536], [0, 1]])
    assert.equal(assignMask(source, mask, invalid), source);
});
