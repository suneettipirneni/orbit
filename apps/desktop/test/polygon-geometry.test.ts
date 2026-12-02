import assert from "node:assert/strict";
import test from "node:test";
import { polygonBox } from "../../web/src/components/note-editor/occlusion/polygon.ts";
import { appendMask, readMasks } from "../../web/src/components/note-editor/occlusion/masks.ts";

test("concave polygons round trip in Anki coordinates", () => {
  const points = [
    { x: 0.1, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.3, y: 0.4 },
    { x: 0.5, y: 0.6 },
    { x: 0.1, y: 0.6 },
  ];
  const box = polygonBox(points);
  assert.ok(box);
  const source = appendMask("", "polygon", 2, box, true);
  const parsed = readMasks(source);
  assert.equal(parsed.masks[0].ordinal, 2);
  assert.equal(parsed.covered, 1);
  for (const [i, p] of parsed.masks[0].points!.entries()) {
    assert.ok(Math.abs(parsed.masks[0].x + p.x * parsed.masks[0].w - points[i].x) < 1e-9);
    assert.ok(Math.abs(parsed.masks[0].y + p.y * parsed.masks[0].h - points[i].y) < 1e-9);
  }
});
test("unfinished, nonfinite and collinear shapes cannot be finished", () => {
  assert.equal(polygonBox([]), undefined);
  assert.equal(
    polygonBox([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]),
    undefined,
  );
  assert.equal(
    polygonBox([
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ]),
    undefined,
  );
  assert.equal(
    polygonBox([
      { x: 0, y: 0 },
      { x: NaN, y: 0.5 },
      { x: 1, y: 1 },
    ]),
    undefined,
  );
});

test("moving a corner rebases bounds without shifting the other corners", async () => {
  const { movePolygonVertex } =
    await import("../../web/src/components/note-editor/occlusion/polygon.ts");
  const initial = polygonBox([
    { x: 0.2, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.5, y: 0.5 },
    { x: 0.2, y: 0.5 },
  ])!;
  const moved = movePolygonVertex(initial, 0, -0.1, -0.1);
  const absolute = moved.points!.map((p) => [moved.x + p.x * moved.w, moved.y + p.y * moved.h]);
  for (const [i, expected] of [
    [0.1, 0.1],
    [0.5, 0.2],
    [0.5, 0.5],
    [0.2, 0.5],
  ].entries()) {
    assert.ok(Math.abs(absolute[i][0] - expected[0]) < 1e-9);
    assert.ok(Math.abs(absolute[i][1] - expected[1]) < 1e-9);
  }
  const clamped = movePolygonVertex(initial, 0, -2, -2);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 0);
});

test("corner insertion preserves the outline and removal retains valid geometry", async () => {
  const { insertPolygonVertex, removePolygonVertex } =
    await import("../../web/src/components/note-editor/occlusion/polygon.ts");
  const square = polygonBox([
    { x: 0.2, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.5, y: 0.5 },
    { x: 0.2, y: 0.5 },
  ])!;
  const split = insertPolygonVertex(square, 0);
  assert.equal(split.points.length, 5);
  assert.deepEqual(split.points[1], { x: 0.5, y: 0 });
  const removed = removePolygonVertex(split, 1);
  assert.deepEqual(removed, square);
  const triangle = removePolygonVertex(square, 0);
  assert.equal(triangle.points?.length, 3);
  assert.equal(removePolygonVertex(triangle, 0), triangle);
  const closing = insertPolygonVertex(square, 3);
  assert.deepEqual(closing.points.at(-1), { x: 0, y: 0.5 });
});

test("rotated corner edits follow image axes and preserve untouched vertices on rectangular images", async () => {
  const { movePolygonVertex, insertPolygonVertex, removePolygonVertex } =
    await import("../../web/src/components/note-editor/occlusion/polygon.ts");
  const local = polygonBox([
    { x: 0.4, y: 0.4 },
    { x: 0.5, y: 0.4 },
    { x: 0.45, y: 0.45 },
    { x: 0.5, y: 0.5 },
    { x: 0.4, y: 0.5 },
  ])!;
  for (const [width, height] of [
    [1200, 400],
    [400, 1200],
    [800, 800],
  ]) {
    for (const angle of [18, 90, -45, 180]) {
      const initial = { ...local, angle };
      const positions = (box: typeof initial) =>
        box.points.map((p) => {
          const a = (angle * Math.PI) / 180,
            x = p.x * box.w * width,
            y = p.y * box.h * height;
          return [
            box.x + (x * Math.cos(a) - y * Math.sin(a)) / width,
            box.y + (x * Math.sin(a) + y * Math.cos(a)) / height,
          ];
        });
      const close = (actual: number[][], expected: number[][], tolerance = 1e-9) => {
        assert.equal(actual.length, expected.length);
        actual.forEach((p, i) =>
          p.forEach((v, j) =>
            assert.ok(
              Math.abs(v - expected[i][j]) < tolerance,
              JSON.stringify({ width, height, angle, actual, expected }),
            ),
          ),
        );
      };
      const before = positions(initial);
      const moved = movePolygonVertex(initial, 0, -0.035, 0.025, width, height) as typeof initial;
      assert.equal(moved.angle, angle);
      close(
        positions(moved),
        before.map((p, i) => (i ? p : [p[0] - 0.035, p[1] + 0.025])),
      );
      const split = insertPolygonVertex(moved, 0);
      const displayed = positions(moved);
      close(positions(split), [
        displayed[0],
        [(displayed[0][0] + displayed[1][0]) / 2, (displayed[0][1] + displayed[1][1]) / 2],
        ...displayed.slice(1),
      ]);
      close(positions(removePolygonVertex(split, 1, width, height) as typeof initial), displayed);
      close(
        positions(removePolygonVertex(moved, 0, width, height) as typeof initial),
        displayed.slice(1),
      );
      const clamped = movePolygonVertex(initial, 0, -10, 10, width, height) as typeof initial;
      close(
        positions(clamped),
        before.map((p, i) => (i ? p : [0, 1])),
      );
      const saved = readMasks(appendMask("", "polygon", 2, moved, true)).masks[0];
      close(positions(saved as typeof initial), positions(moved), 0.00025);
    }
  }
});
