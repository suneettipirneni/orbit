import type { CSSProperties } from "react";
import type { ColumnKey } from "./columns";
import type { ColumnLayout } from "./use-column-layout";

export function tableSizing(
  columns: { key: ColumnKey; width: number; defaultWidth: number }[],
  primary: ColumnKey,
  layout: ColumnLayout,
) {
  type Column = (typeof columns)[number];
  function defaultWidth(c: Column) {
    return `var(--grid-${c.key}-width, ${c.defaultWidth}px)`;
  }
  function columnWidth(c: Column) {
    return layout.widths[c.key] === undefined ? defaultWidth(c) : c.width + "px";
  }
  const otherWidths = columns.filter((c) => c.key !== primary).map(columnWidth);
  // Keep the flexible column at its natural width as a neighboring edge moves.
  // Percentages follow the scrollport, including its scrollbar and borders.
  // A narrow grid may have a smaller default than the column definition.
  const adjustments = columns
    .filter((c) => c.key !== primary && layout.widths[c.key] !== undefined)
    .map((c) => ` + ${c.width}px - ${defaultWidth(c)}`)
    .join("");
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
      width: primaryWidth ? size : adjustments ? `calc(100%${adjustments})` : undefined,
    } satisfies CSSProperties,
    column: (c: Column) => (c.key === primary ? primaryWidth : columnWidth(c)),
    scroll:
      primaryWidth && primary === layout.pinned
        ? { scrollPaddingLeft: `calc(32px + ${primaryWidth})` }
        : undefined,
  };
}
