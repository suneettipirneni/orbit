import type { CardScope } from "./index";
export interface SavedSearch {
  /** Name identifying this saved search. */
  name: string;
  /** Search expression used to select matching records. */
  query: string;
}
export type SavedSearchChange =
  | { action: "save"; name: string; query: string; scope: CardScope; original?: SavedSearch }
  | { action: "delete"; original: SavedSearch };
