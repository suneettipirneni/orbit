import type { Grade } from "./collection";

export const swipeDirections = {
  again: { x: -1, y: 0, icon: "xmark.circle.fill", label: "Again" },
  hard: { x: 0, y: 1, icon: "exclamationmark.triangle.fill", label: "Hard" },
  good: { x: 1, y: 0, icon: "checkmark.circle.fill", label: "Good" },
  easy: { x: 0, y: -1, icon: "star.fill", label: "Easy" },
} as const satisfies Record<Grade, { x: number; y: number; icon: string; label: string }>;

// Only a measured native answer can give its scroll area to the rating gesture.
// Web content can grow as attachments load, so it always keeps its scroll area.
export function answerFits(
  answer: { y: number; height: number } | undefined,
  viewport: number,
  padding: number,
) {
  return !!answer && answer.height > 0 && answer.y + answer.height + padding <= viewport + 1;
}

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

// The scheduler includes the current turn in remaining.
export function stackLayers(remaining: number) {
  return [4, 3, 2, 1].filter((depth) => depth < remaining);
}

export const maxFlightMs = 215;

// Only the live displacement can arm a rating. Velocity shapes the flight
// after release, so a fast flick back to center can never submit an answer.
export function flight(
  grade: Grade,
  width: number,
  height: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
) {
  "worklet";
  const direction = swipeDirections[grade];
  const speed = Math.max(0, vx * direction.x + vy * direction.y);
  const duration = Math.max(135, maxFlightMs - speed * 0.04);
  const drift = duration / 2000;
  return {
    x: direction.x ? direction.x * Math.max(width, Math.abs(x) + width * 0.45) : x + vx * drift,
    y: direction.y
      ? direction.y * Math.max(height * 0.8, Math.abs(y) + height * 0.35)
      : y + vy * drift,
    duration,
  };
}
