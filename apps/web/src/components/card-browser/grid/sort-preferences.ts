import { cardSortColumns, noteSortColumns, type CardSort } from "@orbit/contracts";
import type { BrowserMode } from "../use-card-search";

const storageKey = (mode: BrowserMode) => "orbit.browser.sort." + mode;

export function readSort(mode: BrowserMode): CardSort | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(mode)) ?? "null");
    const columns = mode === "cards" ? cardSortColumns : noteSortColumns;
    if (columns.includes(value?.column) && ["asc", "desc"].includes(value.direction)) return value;
  } catch {
    // A missing or outdated preference uses the collection's default order.
  }
}

export function writeSort(mode: BrowserMode, sort: CardSort) {
  try {
    localStorage.setItem(storageKey(mode), JSON.stringify(sort));
  } catch {
    // The current view still sorts when storage is unavailable.
  }
}
