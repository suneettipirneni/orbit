export type ProfileOperation =
  | { action: "list" }
  | { action: "create"; name: string }
  | { action: "rename"; name: string; next: string }
  | { action: "remove"; name: string }
  | { action: "switch"; name: string };
export interface ProfileOverview {
  /** Current selection in the profile overview. */
  active: string;
  /** Names available for selection. */
  names: string[];
}
