import { maskAssignment } from "./masks";
import { Fragment } from "react";
import { PolygonEdge } from "./polygon-edge";
import type { Box, Mask } from "./masks";
import { movePolygonVertex, removePolygonVertex } from "./polygon";

interface PolygonVerticesProps {
  /** Occlusion shape currently being edited. */
  mask: Mask;
  /** Bounding rectangle of the selected region. */
  box: Box;
  /** Horizontal extent available for layout. */
  width: number;
  /** Vertical extent available for layout. */
  height: number;
  /** Reports the edited value to the owner. */
  change: (mask: Mask, box: Box) => void;
}

export function PolygonVertices({ mask, box, width, height, change }: PolygonVerticesProps) {
  return (
    <g
      data-mask={mask.start}
      transform={`rotate(${box.angle ?? 0} ${box.x * width} ${box.y * height})`}
      className="fill-background stroke-primary"
    >
      {box.points?.map((p, index) => (
        <Fragment key={index}>
          <PolygonEdge
            mask={mask}
            box={box}
            index={index}
            width={width}
            height={height}
            change={change}
          />
          <circle
            data-vertex={index}
            role="button"
            tabIndex={0}
            aria-label={`${maskAssignment(mask)} polygon corner ${index + 1}`}
            cx={(box.x + p.x * box.w) * width}
            cy={(box.y + p.y * box.h) * height}
            r={width * 0.007}
            vectorEffect="non-scaling-stroke"
            strokeWidth={1.5}
            className="cursor-move"
            onKeyDown={(event) => {
              if (event.key === "Delete" || event.key === "Backspace") {
                event.preventDefault();
                event.stopPropagation();
                const next = removePolygonVertex(mask, index, width, height);
                if (next !== mask) {
                  event.currentTarget.parentElement
                    ?.querySelector<SVGElement>(`[data-vertex="${Math.max(0, index - 1)}"]`)
                    ?.focus();
                  change(mask, next);
                }
                return;
              }
              const delta: Record<string, [number, number]> = {
                ArrowLeft: [-0.002, 0],
                ArrowRight: [0.002, 0],
                ArrowUp: [0, -0.002],
                ArrowDown: [0, 0.002],
              };
              const direction = delta[event.key];
              if (!direction) return;
              event.preventDefault();
              event.stopPropagation();
              const step = event.shiftKey ? 5 : 1;
              change(
                mask,
                movePolygonVertex(
                  mask,
                  index,
                  direction[0] * step,
                  direction[1] * step,
                  width,
                  height,
                ),
              );
            }}
          />
        </Fragment>
      ))}
    </g>
  );
}
