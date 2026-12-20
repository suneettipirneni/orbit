import type { Box, Mask } from "./masks";
import { insertPolygonVertex } from "./polygon";

interface PolygonEdgeProps {
  /** Occlusion shape currently being edited. */
  mask: Mask;
  /** Bounding rectangle of the selected region. */
  box: Box;
  /** Zero-based position in the containing list. */
  index: number;
  /** Horizontal extent available for layout. */
  width: number;
  /** Vertical extent available for layout. */
  height: number;
  /** Reports the edited value to the owner. */
  change: (mask: Mask, box: Box) => void;
}

export function PolygonEdge({ mask, box, index, width, height, change }: PolygonEdgeProps) {
  const point = box.points![index],
    next = box.points![(index + 1) % box.points!.length];
  const add = () => change(mask, insertPolygonVertex(mask, index));
  return (
    <circle
      role="button"
      tabIndex={0}
      aria-label={`Add polygon corner after ${index + 1}`}
      cx={(box.x + ((point.x + next.x) / 2) * box.w) * width}
      cy={(box.y + ((point.y + next.y) / 2) * box.h) * height}
      r={width * 0.004}
      vectorEffect="non-scaling-stroke"
      strokeWidth={1}
      className="cursor-copy fill-primary/30"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={add}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        add();
      }}
    />
  );
}
