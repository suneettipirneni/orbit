import { maskAssignment } from "./masks";
import { movePolygonVertex } from "./polygon";
import { PolygonVertices } from "./polygon-vertices";
import { Button } from "@orbit/ui/button";
import { MaskShape } from "./mask-shape";
import { usePolygonDrawing } from "./use-polygon-drawing";
import { useState, type PointerEvent } from "react";
import { moveBox, resizeBox, resizeRotatedBox, type Box, type Mask, type Shape } from "./masks";

type Point = { x: number; y: number };
type Drag = {
  id: number;
  origin: Point;
  current: Point;
  mask?: Mask;
  resize: boolean;
  vertex?: number;
};
function bounds(drag: Drag, width: number, height: number): Box {
  const { origin, current, mask } = drag;
  const dx = current.x - origin.x,
    dy = current.y - origin.y;
  if (mask) {
    if (drag.vertex !== undefined)
      return movePolygonVertex(mask, drag.vertex, dx, dy, width, height);
    if (!drag.resize) return moveBox(mask, dx, dy);
    return resizeRotatedBox(mask, dx, dy, width, height);
  }
  return {
    x: Math.min(origin.x, current.x),
    y: Math.min(origin.y, current.y),
    w: Math.abs(dx),
    h: Math.abs(dy),
  };
}
function point(e: PointerEvent<SVGSVGElement>) {
  const svg = e.currentTarget;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return {
    x: Math.min(1, Math.max(0, p.x / svg.viewBox.baseVal.width)),
    y: Math.min(1, Math.max(0, p.y / svg.viewBox.baseVal.height)),
  };
}
interface Props {
  /** Image displayed behind the annotations. */
  image: { url: string; width: number; height: number };
  /** Shapes hiding portions of the image. */
  masks: Mask[];
  /** Current editing tool. */
  tool: Shape | "select";
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Current selection in the mask canvas. */
  selected?: number;
  /** Reports the chosen item to the owner. */
  select: (start?: number) => void;
  /** Starts adding an item. */
  add: (box: Box) => void;
  /** Reports the edited value to the owner. */
  change: (mask: Mask, box?: Box) => void;
}
export function MaskCanvas({ image, masks, tool, disabled, selected, select, add, change }: Props) {
  const polygon = usePolygonDrawing(add);
  const [drag, setDrag] = useState<Drag>();
  const w = image.width,
    h = image.height;
  return (
    <div className="flex flex-col items-center overflow-hidden rounded-lg border bg-muted/50 p-2">
      <svg
        role="group"
        aria-label="Image mask canvas"
        tabIndex={tool === "polygon" ? 0 : undefined}
        onKeyDown={(e) => {
          if (tool !== "polygon" || disabled) return;
          if (e.key === "Enter" || (e.key === "Escape" && polygon.points.length)) {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Enter") polygon.finish();
            else polygon.cancel();
          }
        }}
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="block h-auto max-h-[44dvh] max-w-full touch-none select-none"
        style={{ cursor: tool === "select" ? "default" : "crosshair" }}
        onPointerDown={(e) => {
          if (disabled || !e.isPrimary || e.button !== 0) return;
          if (tool === "text") {
            add({ ...point(e), w: 0.2, h: 0.08 });
            return;
          }
          if (tool === "polygon") {
            e.currentTarget.focus();
            const screen = e.currentTarget.getBoundingClientRect();
            polygon.push(point(e), screen.width, screen.height);
            return;
          }
          const handle = (e.target as Element).closest("[data-mask]");
          const mask =
            tool === "select" && handle
              ? masks.find((m) => m.start === Number(handle.getAttribute("data-mask")))
              : undefined;
          if (tool === "select") {
            select(mask?.start);
            if (!mask) return;
          }
          const origin = point(e);
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag({
            id: e.pointerId,
            origin,
            current: origin,
            mask,
            resize: (e.target as Element).hasAttribute("data-resize"),
            vertex: (e.target as Element).hasAttribute("data-vertex")
              ? Number((e.target as Element).getAttribute("data-vertex"))
              : undefined,
          });
        }}
        onPointerMove={(e) => {
          if (drag?.id === e.pointerId) setDrag({ ...drag, current: point(e) });
        }}
        onPointerCancel={() => setDrag(undefined)}
        onLostPointerCapture={() => setDrag(undefined)}
        onPointerUp={(e) => {
          if (!drag || drag.id !== e.pointerId) return;
          const box = bounds({ ...drag, current: point(e) }, w, h);
          setDrag(undefined);
          if (disabled) return;
          if (drag.mask) {
            if (
              box.x !== drag.mask.x ||
              box.y !== drag.mask.y ||
              box.w !== drag.mask.w ||
              box.h !== drag.mask.h ||
              box.points !== drag.mask.points
            )
              change(drag.mask, box);
          } else if (box.w * w >= 1 && box.h * h >= 1 && box.w >= 0.002 && box.h >= 0.002) add(box);
        }}
      >
        <image href={image.url} width={w} height={h} pointerEvents="none" />
        {masks.map((mask) => {
          const box = drag?.mask?.start === mask.start ? bounds(drag, w, h) : mask;
          const active = selected === mask.start;
          return (
            <g
              key={mask.start}
              data-mask={mask.start}
              transform={`rotate(${box.angle ?? 0} ${box.x * w} ${box.y * h})`}
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-label={
                mask.shape === "text" && mask.ordinals.every((n) => n === 0)
                  ? "Text annotation"
                  : `${maskAssignment(mask)} ${mask.shape === "rect" ? "rectangle" : mask.shape} mask`
              }
              aria-pressed={active}
              onFocus={() => select(mask.start)}
              onKeyDown={(e) => {
                if (disabled) return;
                if (mask.shape === "text" && e.shiftKey) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  select(mask.start);
                  return;
                }
                if (["Backspace", "Delete"].includes(e.key)) {
                  e.preventDefault();
                  change(mask);
                  return;
                }
                const delta: Record<string, [number, number]> = {
                  ArrowLeft: [-0.01, 0],
                  ArrowRight: [0.01, 0],
                  ArrowUp: [0, -0.01],
                  ArrowDown: [0, 0.01],
                };
                if (delta[e.key]) {
                  e.preventDefault();
                  change(mask, (e.shiftKey ? resizeBox : moveBox)(mask, ...delta[e.key]));
                }
              }}
              className={
                active ? "fill-primary/50 stroke-primary" : "fill-primary/25 stroke-primary/80"
              }
            >
              <MaskShape shape={mask.shape} box={box} width={w} height={h} />
              {active && (
                <rect
                  aria-hidden="true"
                  pointerEvents="none"
                  x={box.x * w}
                  y={box.y * h}
                  width={box.w * w}
                  height={box.h * h}
                  fill="none"
                  stroke="white"
                  strokeWidth={1.5}
                  strokeDasharray="4 2"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {active && tool === "select" && mask.shape !== "text" && (
                <rect
                  data-resize=""
                  x={(box.x + box.w) * w - w * 0.009}
                  y={(box.y + box.h) * h - h * 0.014}
                  width={w * 0.018}
                  height={h * 0.028}
                  className="cursor-nwse-resize fill-background"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </g>
          );
        })}
        {tool === "select" &&
          !disabled &&
          masks
            .filter((mask) => mask.start === selected && mask.shape === "polygon")
            .map((mask) => (
              <PolygonVertices
                key={mask.start}
                mask={mask}
                box={drag?.mask?.start === mask.start ? bounds(drag, w, h) : mask}
                width={w}
                height={h}
                change={change}
              />
            ))}
        {drag && !drag.mask && tool !== "select" && (
          <g className="pointer-events-none fill-primary/30 stroke-primary">
            <MaskShape shape={tool} box={bounds(drag, w, h)} width={w} height={h} />
          </g>
        )}
        {tool === "polygon" && polygon.points.length > 0 && (
          <g className="pointer-events-none fill-primary/25 stroke-primary">
            <polyline
              points={polygon.points.map((p) => p.x * w + "," + p.y * h).join(" ")}
              vectorEffect="non-scaling-stroke"
              strokeWidth={1.5}
            />
            {polygon.points.map((p, i) => (
              <circle key={i} cx={p.x * w} cy={p.y * h} r={w * 0.005} />
            ))}
          </g>
        )}
      </svg>
      {tool === "polygon" && polygon.points.length > 0 && (
        <div className="mt-2 flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={polygon.cancel}
          >
            Cancel polygon
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={disabled || !polygon.canFinish}
            onClick={polygon.finish}
          >
            Finish polygon
          </Button>
        </div>
      )}
    </div>
  );
}
