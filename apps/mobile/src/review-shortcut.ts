import type { Grade } from "./collection";

const ratings = { "1": "again", "2": "hard", "3": "good", "4": "easy" } as const;

export type ReviewKey = "confirm" | keyof typeof ratings;

export function reviewShortcut(key: ReviewKey, revealed: boolean): Grade | "reveal" | undefined {
  if (key === "confirm") return revealed ? "good" : "reveal";
  return revealed ? ratings[key] : undefined;
}
