import type { Grade } from "./collection";

export const swipeDirections = {
  again: { x: -1, y: 0, icon: "arrow.left", label: "Again" },
  hard: { x: 0, y: 1, icon: "arrow.down", label: "Hard" },
  good: { x: 1, y: 0, icon: "arrow.right", label: "Good" },
  easy: { x: 0, y: -1, icon: "arrow.up", label: "Easy" },
} as const satisfies Record<Grade, { x: number; y: number; icon: string; label: string }>;

export type SwipePreview = { grade: Grade; progress: number };

export function swipePreview(x: number, y: number, threshold: number): SwipePreview | null {
  "worklet";
  const horizontal = Math.abs(x);
  const vertical = Math.abs(y);
  const distance = Math.max(horizontal, vertical);
  // Leave a neutral wedge between neighboring grades. Only travel along the
  // chosen axis counts, so crossing a diagonal cannot silently switch ratings.
  if (distance < 10 || Math.min(horizontal, vertical) > distance * 0.8) return null;
  const grade = horizontal > vertical ? (x < 0 ? "again" : "good") : y < 0 ? "easy" : "hard";
  return { grade, progress: Math.min(distance / threshold, 1) };
}
