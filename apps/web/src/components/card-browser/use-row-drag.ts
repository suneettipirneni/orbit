import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react";
import { createRowDrag } from "./row-drag-session";

/** The gutter always selects rows. On row content, reserve horizontal drags for cells and decks. */
export function useRowDrag(
  rows: { id: number }[],
  checked: Set<number>,
  disabled: boolean,
  change: (ids: number[], checked: boolean, anchor?: number) => void,
) {
  const drag = useRef<ReturnType<typeof createRowDrag>>(undefined);
  const suppressClick = useRef(false);
  const currentRows = useRef(rows);
  useLayoutEffect(() => {
    currentRows.current = rows;
  }, [rows]);
  const first = rows[0]?.id;
  // A replaced page, disabled grid, or unmount must not leave capture, listeners or an RAF alive.
  useEffect(() => {
    if (disabled || first === undefined) return;
    return () => drag.current?.stop();
  }, [first, disabled]);
  return {
    start(event: PointerEvent<HTMLElement>, index: number, gutter = false) {
      drag.current?.stop();
      suppressClick.current = false;
      if (disabled || event.button !== 0 || event.pointerType !== "mouse" || event.shiftKey) return;
      drag.current = createRowDrag({
        target: event.currentTarget,
        pointer: event.pointerId,
        origin: gutter ? undefined : { x: event.clientX, y: event.clientY },
        index,
        rows: () => currentRows.current,
        checked,
        change,
        finish(suppress) {
          drag.current = undefined;
          suppressClick.current = suppress;
        },
      });
    },
    active() {
      return !!drag.current || suppressClick.current;
    },
    click(detail: number) {
      const suppressed = suppressClick.current;
      suppressClick.current = false;
      return !detail || !suppressed;
    },
  };
}
