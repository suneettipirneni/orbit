import { useState } from "react";
import { polygonBox, type Point } from "./polygon";
import type { Box } from "./masks";

export function usePolygonDrawing(add: (box: Box) => void) {
  const [points, setPoints] = useState<Point[]>([]);
  const box = polygonBox(points);
  function finish() {
    if (!box) return;
    add(box);
    setPoints([]);
  }
  return {
    points,
    canFinish: !!box,
    finish,
    cancel: () => setPoints([]),
    push(point: Point, width: number, height: number) {
      const first = points[0];
      if (box && first && Math.hypot((first.x - point.x) * width, (first.y - point.y) * height) < 8)
        finish();
      else setPoints([...points, point]);
    },
  };
}
