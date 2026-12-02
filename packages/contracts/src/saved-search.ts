import type { CardScope } from "./index";
export interface SavedSearch {
  name: string;
  query: string;
}
export type SavedSearchChange =
  | { action: "save"; name: string; query: string; scope: CardScope; original?: SavedSearch }
  | { action: "delete"; original: SavedSearch };
