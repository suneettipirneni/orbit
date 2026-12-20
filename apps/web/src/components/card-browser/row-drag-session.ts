interface Options {
  /** Destination of the current operation. */
  target: HTMLElement;
  /** Identifier of the pointer that started the drag. */
  pointer: number;
  /** Source of the change or request. */
  origin?: { x: number; y: number };
  /** Zero-based position in the containing list. */
  index: number;
  /** Reads the current row identifiers in display order. */
  rows: () => { id: number }[];
  /** Items checked for the next action. */
  checked: Set<number>;
  /** Reports the edited value to the owner. */
  change: (ids: number[], checked: boolean, anchor?: number) => void;
  /** Reports completion to the caller. */
  finish: (suppressClick: boolean) => void;
}

/** Owns one pointer gesture, including its animation and temporary document listeners. */
export function createRowDrag({
  target,
  pointer,
  origin,
  index: start,
  rows,
  checked,
  change,
  finish,
}: Options) {
  const table = target.closest("table");
  const scroll = table?.closest<HTMLElement>('[data-slot="table-container"]');
  if (!table || !scroll) return;
  let applied = checked;
  let vertical = !origin;
  const anchor = rows()[start].id;
  const select = !checked.has(anchor);
  let end = start,
    moved = false,
    done = false,
    frame = 0;
  let x = 0,
    y = 0,
    previousTime = 0;

  function apply(nextEnd: number, cancel = false) {
    const next = new Set(checked);
    if (!cancel)
      for (const row of rows().slice(Math.min(start, nextEnd), Math.max(start, nextEnd) + 1)) {
        if (select) next.add(row.id);
        else next.delete(row.id);
      }
    const added = [...next].filter((id) => !applied.has(id));
    const removed = [...applied].filter((id) => !next.has(id));
    if (added.length) change(added, true, anchor);
    if (removed.length) change(removed, false, anchor);
    applied = next;
    end = nextEnd;
  }
  function stop(cancel = false) {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    document.removeEventListener("keydown", key, true);
    window.removeEventListener("blur", blur);
    document.removeEventListener("pointermove", pointerMove, true);
    document.removeEventListener("pointerup", pointerUp);
    document.removeEventListener("pointercancel", pointerCancel);
    if (cancel && moved) apply(start, true);
    finish(moved || cancel);
  }
  function key(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    stop(true);
  }
  function blur() {
    stop(true);
  }
  function viewport() {
    const { left, right, top, bottom } = scroll!.getBoundingClientRect();
    // On macOS the scrollport extends behind the workspace toolbar.
    return {
      left,
      right,
      bottom,
      top: table!.tHead?.querySelector("th")?.getBoundingClientRect().bottom ?? top,
    };
  }
  function update(bounds = viewport()) {
    // Stay below the sticky header and above the horizontal scrollbar.
    const pointY = Math.max(bounds.top + 2, Math.min(bounds.bottom - 12, y));
    const row = document.elementFromPoint(x, pointY)?.closest<HTMLElement>("[data-browser-row]");
    if (!row || row.closest("table") !== table) return;
    const next = rows().findIndex((item) => item.id === Number(row.dataset.browserRow));
    if (next < 0 || next === end) return;
    moved = true;
    apply(next);
  }
  function tick(time: number) {
    if (done) return;
    const elapsed = Math.min(32, previousTime ? time - previousTime : 16);
    previousTime = time;
    const bounds = viewport();
    const { top } = bounds;
    const edge = 36;
    const near =
      x >= bounds.left && x <= bounds.right && y >= top - edge && y <= bounds.bottom + edge;
    const speed = !near
      ? 0
      : y < top + edge
        ? -Math.min(1, (top + edge - y) / edge)
        : y > bounds.bottom - edge
          ? Math.min(1, (y - bounds.bottom + edge) / edge)
          : 0;
    if (speed) scroll!.scrollTop += speed * elapsed * 0.65;
    update(bounds);
    frame = requestAnimationFrame(tick);
  }
  function move(clientX: number, clientY: number) {
    // Lock the gesture once, so drifting into another column never changes its meaning.
    if (!vertical && origin) {
      const dx = Math.abs(clientX - origin.x);
      const dy = Math.abs(clientY - origin.y);
      if (Math.max(dx, dy) < 3) return;
      // A diagonal move directly into the sidebar belongs to native deck dragging.
      if (dx > dy || clientX < viewport().left) return stop();
      vertical = true;
    }
    x = clientX;
    y = clientY;
    update();
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function pointerMove(event: PointerEvent) {
    if (event.pointerId === pointer) move(event.clientX, event.clientY);
  }
  function pointerUp(event: PointerEvent) {
    if (event.pointerId === pointer) stop();
  }
  function pointerCancel(event: PointerEvent) {
    if (event.pointerId === pointer) stop(true);
  }
  document.addEventListener("pointermove", pointerMove, true);
  document.addEventListener("pointerup", pointerUp);
  document.addEventListener("pointercancel", pointerCancel);
  document.addEventListener("keydown", key, true);
  window.addEventListener("blur", blur);
  return {
    stop,
  };
}
