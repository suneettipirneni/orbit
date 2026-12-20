import { useRef } from "react";
import { Separator } from "@orbit/ui/components/ui/separator";
import { clampWidth, maxColumnWidth, minColumnWidth, type ColumnLayout } from "./use-column-layout";

interface ColumnResizerProps<Key extends string> {
  /** Column used to locate or order the value. */
  column: Key;
  /** Human-readable text identifying this control. */
  label: string;
  /** Horizontal extent available for layout. */
  width: number;
  /** Arrangement of fields and templates. */
  layout: ColumnLayout<Key>;
}

export function ColumnResizer<Key extends string>({
  column,
  label,
  width,
  layout,
}: ColumnResizerProps<Key>) {
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  const measured = (el: HTMLElement) => el.closest("th")!.getBoundingClientRect().width;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="column-resizer absolute inset-y-0 right-0 z-1 flex w-2 cursor-col-resize touch-none justify-end py-2 focus-visible:ring-2 focus-visible:ring-ring"
      tabIndex={0}
      aria-label={"Resize " + label}
      aria-valuemin={minColumnWidth}
      aria-valuemax={maxColumnWidth}
      aria-valuenow={width}
      aria-valuetext={layout.widths[column] === undefined ? "Default width" : width + " pixels"}
      title={"Resize " + label + " · drag or use arrow keys · double-click to reset"}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        drag.current = { id: e.pointerId, x: e.clientX, width: measured(e.currentTarget) };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (start?.id === e.pointerId && e.clientX !== start.x)
          layout.setPreview({ key: column, width: clampWidth(start.width + e.clientX - start.x) });
        else if (start?.id === e.pointerId) layout.setPreview(undefined);
      }}
      onPointerUp={(e) => {
        const start = drag.current;
        if (start?.id !== e.pointerId) return;
        drag.current = null;
        if (e.clientX !== start.x) layout.resize(column, start.width + e.clientX - start.x);
        else layout.setPreview(undefined);
      }}
      onLostPointerCapture={() => {
        if (drag.current) {
          drag.current = null;
          layout.setPreview(undefined);
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        layout.resize(column);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation();
        layout.resize(
          column,
          measured(e.currentTarget) + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 32 : 8),
        );
      }}
    >
      <Separator orientation="vertical" aria-hidden="true" />
    </div>
  );
}
