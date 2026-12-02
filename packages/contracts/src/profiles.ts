export type ProfileOperation =
  | { action: "list" }
  | { action: "create"; name: string }
  | { action: "rename"; name: string; next: string }
  | { action: "remove"; name: string }
  | { action: "switch"; name: string };
export interface ProfileOverview {
  active: string;
  names: string[];
}
