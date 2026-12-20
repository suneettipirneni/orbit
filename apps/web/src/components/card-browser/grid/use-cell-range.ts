import {
  useLayoutEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import type { CardGridRow } from "@orbit/contracts";
import { valueOf, type ColumnKey } from "./columns";
type Point = { row: number; col: number };
const same = (a: Point, b: Point) => a.row === b.row && a.col === b.col;
export function useCellRange(
  rows: CardGridRow[],
  keys: ColumnKey[],
  select: (id: number) => void,
  check: (row: number, extend: boolean) => void,
  table: RefObject<HTMLTableElement | null>,
  focusRow?: (row: number, column: number) => void,
  loadNext?: () => void,
) {
  const pendingMove = useRef<{ id: number; col: number; extend: boolean } | null>(null);
  const [range, setRange] = useState<{ anchor: Point; end: Point }>({
    anchor: { row: 0, col: 0 },
    end: { row: 0, col: 0 },
  });
  const dragging = useRef(false);
  const suppressClick = useRef(false);
  const end = {
    row: Math.min(range.end.row, rows.length - 1),
    col: Math.min(range.end.col, keys.length - 1),
  };
  function focus(p: Point) {
    if (focusRow) {
      focusRow(p.row, p.col);
      return;
    }
    const cell = table.current?.tBodies[0]?.rows[p.row]?.cells[p.col + 1];
    (cell?.querySelector<HTMLElement>("button") ?? cell)?.focus();
  }
  function move(p: Point, extend: boolean) {
    setRange((current) => ({ anchor: extend ? current.anchor : p, end: p }));
    focus(p);
  }

  const resumeMove = useEffectEvent((available: typeof rows) => {
    const pending = pendingMove.current;
    if (!pending) return;
    const anchor = available.findIndex((row) => row.id === pending.id);
    if (anchor < 0) pendingMove.current = null;
    else if (anchor + 1 < available.length) {
      pendingMove.current = null;
      move({ row: anchor + 1, col: pending.col }, pending.extend);
    }
  });
  useLayoutEffect(() => {
    resumeMove(rows);
  }, [rows]);
  function pointerDown(p: Point, extend: boolean) {
    dragging.current = true;
    suppressClick.current = extend;
    move(p, extend);
  }
  function enter(p: Point, buttons: number) {
    if (dragging.current && buttons === 1 && !same(end, p)) {
      suppressClick.current = true;
      move(p, true);
    }
  }
  function click() {
    dragging.current = false;
    if (suppressClick.current) {
      suppressClick.current = false;
      return false;
    }
    return true;
  }
  const bounds = {
    top: Math.min(range.anchor.row, end.row),
    bottom: Math.min(rows.length - 1, Math.max(range.anchor.row, end.row)),
    left: Math.min(range.anchor.col, end.col),
    right: Math.min(keys.length - 1, Math.max(range.anchor.col, end.col)),
  };
  function contains(p: Point) {
    return (
      p.row >= bounds.top && p.row <= bounds.bottom && p.col >= bounds.left && p.col <= bounds.right
    );
  }
  function keyDown(e: KeyboardEvent, p: Point) {
    pendingMove.current = null;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) return;
    const next = { ...p };
    if (e.key === "ArrowUp") next.row--;
    else if (e.key === "ArrowDown") next.row++;
    else if (e.key === "ArrowLeft") next.col--;
    else if (e.key === "ArrowRight") next.col++;
    else if (e.key === "Home" || e.key === "End") {
      const last = e.key === "End";
      next.col = last ? keys.length - 1 : 0;
      if (e.metaKey || e.ctrlKey) next.row = last ? rows.length - 1 : 0;
    } else if (e.key === " ") {
      e.preventDefault();
      if (!e.repeat) check(p.row, e.shiftKey);
      return;
    } else if (e.key === "Enter") {
      e.preventDefault();
      select(rows[p.row].id);
      return;
    } else if (e.key === "Escape") {
      move(p, false);
      return;
    } else return;
    e.preventDefault();
    if (next.row === rows.length && loadNext) {
      pendingMove.current = { id: rows[p.row].id, col: p.col, extend: e.shiftKey };
      loadNext();
      return;
    }
    next.row = Math.max(0, Math.min(rows.length - 1, next.row));
    next.col = Math.max(0, Math.min(keys.length - 1, next.col));
    move(next, e.shiftKey);
  }
  function copy() {
    return rows
      .slice(bounds.top, bounds.bottom + 1)
      .map((r) =>
        keys
          .slice(bounds.left, bounds.right + 1)
          .map((k) => valueOf(r, k).replace(/[\t\r\n]+/g, " "))
          .join("\t"),
      )
      .join("\n");
  }
  return {
    table,
    end,
    contains,
    multiple: !same(range.anchor, end),
    edges: (p: Point) =>
      [
        p.row === bounds.top && "top",
        p.row === bounds.bottom && "bottom",
        p.col === bounds.left && "left",
        p.col === bounds.right && "right",
      ]
        .filter(Boolean)
        .join(" "),
    focusCell(p: Point) {
      setRange((current) => (same(current.end, p) ? current : { anchor: p, end: p }));
    },
    pointerDown,
    enter,
    click,
    keyDown,
    copy,
  };
}
