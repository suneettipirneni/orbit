import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react";
import { createRowDrag } from "./row-drag-session";

/** Checkbox-gutter gestures are independent of the grid's copyable cell range. */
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
  useEffect(() => () => drag.current?.stop(), [first, disabled]);
  return {
    start(event: PointerEvent<HTMLElement>, index: number) {
      drag.current?.stop();
      suppressClick.current = false;
      if (disabled || event.button !== 0 || event.pointerType !== "mouse" || event.shiftKey) return;
      drag.current = createRowDrag({
        target: event.currentTarget,
        pointer: event.pointerId,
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
    move(event: PointerEvent<HTMLElement>) {
      if (!drag.current || drag.current.pointer !== event.pointerId || disabled) return;
      event.preventDefault();
      drag.current.move(event.clientX, event.clientY);
    },
    end(event: PointerEvent<HTMLElement>, cancel = false) {
      if (drag.current?.pointer === event.pointerId) drag.current.stop(cancel);
    },
    click() {
      const suppressed = suppressClick.current;
      suppressClick.current = false;
      return !suppressed;
    },
  };
}
