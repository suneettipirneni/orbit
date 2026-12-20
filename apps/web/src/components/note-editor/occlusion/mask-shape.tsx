import type { Box, Shape } from "./masks";

interface MaskShapeProps {
  /** Geometry of the annotation. */
  shape: Shape;
  /** Bounding rectangle of the selected region. */
  box: Box;
  /** Horizontal extent available for layout. */
  width: number;
  /** Vertical extent available for layout. */
  height: number;
}

export function MaskShape({ shape, box, width: w, height: h }: MaskShapeProps) {
  const x = box.x * w,
    y = box.y * h,
    width = box.w * w,
    height = box.h * h;
  const common = { vectorEffect: "non-scaling-stroke", strokeWidth: 1.5 };
  if (shape === "text") {
    const size = (box.fs ?? 0.04) * h * (box.scale ?? 1);
    return (
      <g stroke="none">
        <rect x={x} y={y} width={width} height={height} fill="white" />
        <text
          x={x}
          y={y + size * 0.93}
          fontFamily="Arial"
          fontSize={size}
          fill={box.fill ?? "black"}
        >
          {(box.text ?? "").split("\n").map((line, i) => (
            <tspan key={i} x={x} dy={i ? size * 1.13 : 0}>
              {line}
            </tspan>
          ))}
        </text>
      </g>
    );
  }
  if (shape === "polygon")
    return (
      <polygon
        {...common}
        points={(box.points ?? []).map((p) => `${x + p.x * width},${y + p.y * height}`).join(" ")}
      />
    );
  return shape === "rect" ? (
    <rect {...common} x={x} y={y} width={width} height={height} />
  ) : (
    <ellipse {...common} cx={x + width / 2} cy={y + height / 2} rx={width / 2} ry={height / 2} />
  );
}
