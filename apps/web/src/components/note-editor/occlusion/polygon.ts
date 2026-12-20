export interface Point {
  /** Horizontal coordinate. */
  x: number;
  /** Vertical coordinate. */
  y: number;
}
export function polygonBox(points: Point[]) {
  if (points.length < 3 || points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    return;
  const x = Math.min(...points.map((p) => p.x));
  const y = Math.min(...points.map((p) => p.y));
  const w = Math.max(...points.map((p) => p.x)) - x;
  const h = Math.max(...points.map((p) => p.y)) - y;
  if (w <= 0 || h <= 0) return;
  // Reject collinear polygons; concave regions remain valid.
  const area = points.reduce((sum, p, i) => {
    const next = points[(i + 1) % points.length];
    return sum + p.x * next.y - next.x * p.y;
  }, 0);
  if (Math.abs(area) < 1e-10) return;
  return { x, y, w, h, points: points.map((p) => ({ x: (p.x - x) / w, y: (p.y - y) / h })) };
}

type PolygonBox = { x: number; y: number; w: number; h: number; points?: Point[]; angle?: number };

// Anki rotates around the shape origin in image pixels, not normalized coordinates.
function rotate(point: Point, angle: number, width: number, height: number): Point {
  const radians = (angle * Math.PI) / 180;
  return {
    x: (point.x * width * Math.cos(radians) - point.y * height * Math.sin(radians)) / width,
    y: (point.x * width * Math.sin(radians) + point.y * height * Math.cos(radians)) / height,
  };
}

function rebase(box: PolygonBox, points: Point[], width: number, height: number) {
  const next = polygonBox(points);
  if (!next) return box;
  const offset = rotate({ x: next.x - box.x, y: next.y - box.y }, box.angle ?? 0, width, height);
  return { ...box, ...next, x: box.x + offset.x, y: box.y + offset.y };
}

// Deltas follow screen axes even when the polygon is rotated. Rebasing its local
// bounds also moves the rotation origin, leaving every untouched vertex fixed.
export function movePolygonVertex(
  box: PolygonBox,
  index: number,
  dx: number,
  dy: number,
  width = 1,
  height = 1,
) {
  const vertex = box.points?.[index];
  if (!vertex || width <= 0 || height <= 0) return box;
  const displayed = rotate(
    { x: vertex.x * box.w, y: vertex.y * box.h },
    box.angle ?? 0,
    width,
    height,
  );
  const target = {
    x: Math.max(0, Math.min(1, box.x + displayed.x + dx)) - box.x,
    y: Math.max(0, Math.min(1, box.y + displayed.y + dy)) - box.y,
  };
  const local = rotate(target, -(box.angle ?? 0), width, height);
  return rebase(
    box,
    box.points!.map((p, i) => ({
      x: box.x + (i === index ? local.x : p.x * box.w),
      y: box.y + (i === index ? local.y : p.y * box.h),
    })),
    width,
    height,
  );
}

export function insertPolygonVertex<T extends { points?: Point[]; angle?: number }>(
  box: T,
  index: number,
): T {
  const points = box.points;
  if (!points?.[index] || points.length < 3) return box;
  const p = points[index],
    next = points[(index + 1) % points.length];
  return {
    ...box,
    points: [
      ...points.slice(0, index + 1),
      { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 },
      ...points.slice(index + 1),
    ],
  };
}

export function removePolygonVertex(box: PolygonBox, index: number, width = 1, height = 1) {
  if (!box.points?.[index] || box.points.length <= 3 || width <= 0 || height <= 0) return box;
  return rebase(
    box,
    box.points
      .filter((_, i) => i !== index)
      .map((p) => ({ x: box.x + p.x * box.w, y: box.y + p.y * box.h })),
    width,
    height,
  );
}
