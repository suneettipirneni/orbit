import { useState } from "react";
import type { ColumnKey } from "./columns";

export const minColumnWidth = 48;
export const maxColumnWidth = 4096;
export const clampWidth = (width: number) =>
  Math.min(maxColumnWidth, Math.max(minColumnWidth, Math.round(width)));

interface SavedLayout<Key extends string> {
  /** Ordering rule used to arrange the entries. */
  order: Key[];
  /** Widths of the visible columns. */
  widths: Partial<Record<Key, number>>;
}

function readLayout<Key extends string>(storage: string, keys: Key[]): SavedLayout<Key> {
  const initialLayout: SavedLayout<Key> = { order: [], widths: {} };
  try {
    const value = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (!value) return initialLayout;
    const widths: SavedLayout<Key>["widths"] = {};
    for (const key of keys) {
      if (Number.isFinite(value.widths?.[key])) widths[key] = clampWidth(value.widths[key]);
    }
    return {
      order: Array.isArray(value.order)
        ? [...new Set<Key>(value.order.filter((k: Key) => keys.includes(k)))]
        : [],
      widths,
    };
  } catch {
    return initialLayout;
  }
}

export function useColumnLayout<Key extends string>(storage: string, keys: Key[], pinned?: Key) {
  const [saved, setSaved] = useState(() => readLayout(storage, keys));
  const [preview, setPreview] = useState<{ key: Key; width: number }>();
  const order = [...new Set([...(pinned ? [pinned] : []), ...saved.order, ...keys])];
  function save(next: SavedLayout<Key>) {
    setSaved(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
    } catch {
      // Keep the layout usable when local storage is unavailable.
    }
  }
  function move(key: Key, target: Key, before: boolean) {
    if (
      key === target ||
      key === pinned ||
      target === pinned ||
      !keys.includes(key) ||
      !keys.includes(target)
    )
      return;
    const next = order.filter((item) => item !== key);
    next.splice(next.indexOf(target) + (before ? 0 : 1), 0, key);
    save({ ...saved, order: next });
  }
  function resize(key: Key, width?: number) {
    setPreview(undefined);
    const widths = { ...saved.widths };
    if (width === undefined) delete widths[key];
    else widths[key] = clampWidth(width);
    save({ ...saved, widths });
  }
  return {
    order,
    pinned,
    move,
    resize,
    setPreview,
    widths: preview ? { ...saved.widths, [preview.key]: preview.width } : saved.widths,
    customized: saved.order.length > 0 || Object.keys(saved.widths).length > 0,
    reset: () => {
      setPreview(undefined);
      save({ order: [], widths: {} });
    },
  };
}
export type ColumnLayout<Key extends string = ColumnKey> = ReturnType<typeof useColumnLayout<Key>>;
