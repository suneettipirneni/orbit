import { useState } from "react";
import type { ColumnKey } from "./columns";

export const minColumnWidth = 48;
export const maxColumnWidth = 4096;
export const clampWidth = (width: number) =>
  Math.min(maxColumnWidth, Math.max(minColumnWidth, Math.round(width)));

interface SavedLayout {
  order: ColumnKey[];
  widths: Partial<Record<ColumnKey, number>>;
}
const initialLayout: SavedLayout = { order: [], widths: {} };

function readLayout(storage: string, keys: ColumnKey[]): SavedLayout {
  try {
    const value = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (!value) return initialLayout;
    return {
      order: Array.isArray(value.order)
        ? [...new Set<ColumnKey>(value.order.filter((k: ColumnKey) => keys.includes(k)))]
        : [],
      widths: Object.fromEntries(
        keys
          .filter((k) => Number.isFinite(value.widths?.[k]))
          .map((k) => [k, clampWidth(value.widths[k])]),
      ),
    };
  } catch {
    return initialLayout;
  }
}

export function useColumnLayout(storage: string, keys: ColumnKey[], pinned?: ColumnKey) {
  const [saved, setSaved] = useState(() => readLayout(storage, keys));
  const [preview, setPreview] = useState<{ key: ColumnKey; width: number }>();
  const order = [...new Set([...(pinned ? [pinned] : []), ...saved.order, ...keys])];
  function save(next: SavedLayout) {
    setSaved(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
    } catch {
      // Keep the layout usable when local storage is unavailable.
    }
  }
  function move(key: ColumnKey, target: ColumnKey, before: boolean) {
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
  function resize(key: ColumnKey, width?: number) {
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
      save(initialLayout);
    },
  };
}
export type ColumnLayout = ReturnType<typeof useColumnLayout>;
