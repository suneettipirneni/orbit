import type { CSSProperties } from "react";
import type { ColumnKey } from "./columns";
import type { ColumnLayout } from "./use-column-layout";

export function tableSizing(
  columns: { key: ColumnKey; width: number; defaultWidth: number }[],
  primary: ColumnKey,
  layout: ColumnLayout,
) {
  function columnWidth(c: { key: ColumnKey; width: number }) {
    if (layout.widths[c.key] === undefined && (c.key === "state" || c.key === "due")) {
      return `var(--grid-${c.key}-width, ${c.width}px)`;
    }
    return c.width + "px";
  }
  const otherWidths = columns.filter((c) => c.key !== primary).map(columnWidth);
  // Keep the flexible column at its natural width as a neighboring edge moves.
  // Percentages follow the scrollport, including its scrollbar and borders.
  const delta = columns.reduce(
    (sum, c) => sum + (c.key === primary ? 0 : c.width - c.defaultWidth),
    0,
  );
  const width = layout.widths[primary];
  const primaryWidth =
    width === undefined
      ? undefined
      : primary === layout.pinned
        ? `min(${width}px, max(96px, calc(100cqw - 108px)))`
        : width + "px";
  const minimum = primary === "question" ? "var(--question-width)" : "138px";
  const size = `calc(${["32px", ...otherWidths, primaryWidth ?? minimum].join(" + ")})`;
  return {
    table: {
      minWidth: size,
      width: primaryWidth ? size : delta ? `calc(100% + ${delta}px)` : undefined,
    } satisfies CSSProperties,
    column: (c: { key: ColumnKey; width: number }) =>
      c.key === primary ? primaryWidth : columnWidth(c),
    scroll:
      primaryWidth && primary === layout.pinned
        ? { scrollPaddingLeft: `calc(32px + ${primaryWidth})` }
        : undefined,
  };
}
