import { useAsyncRead } from "@orbit/react-hooks";
import { useReducer } from "react";
import { request } from "../../lib/api";
import { entryKey, type CatalogEntry } from "./catalog-entry";
import type { SortOrder } from "./library-toolbar";
const load = (_: unknown, signal?: AbortSignal) => request("typeCatalog", {}, signal);
export interface TypeChange {
  /** Text to present to the user. */
  message: string;
  /** Opaque handle tying the request to its prepared state. */
  ticket?: string;
  /** Operation available to undo. */
  undo: "undoRestoreType" | "undoDeleteType";
}
interface State {
  /** Card templates in note type order. */
  templates: boolean;
  /** Ordered entries to display. */
  list: boolean;
  /** Ordering rule used to arrange the entries. */
  order: SortOrder;
  /** Search expression used to select matching records. */
  query: string;
  /** Current selection in the use type library. */
  selected?: string;
  /** Zero-based position in the containing list. */
  index: number;
  /** Whether the surface blocks interaction with its parent. */
  modal?: "create" | "fields" | "edit" | "add" | "delete" | "latex" | "restore";
  /** Destination of the current operation. */
  target?: CatalogEntry;
  /** Individual change being inspected. */
  change?: TypeChange;
}
export function useTypeLibrary(profile: string, revision: number, setOpen: (b: boolean) => void) {
  const { source, data: types, error } = useAsyncRead(load, profile, revision);
  const [s, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    { templates: false, list: true, order: "name", query: "", index: 0 },
  );
  const entries = (types ?? []).flatMap((type) =>
    s.templates ? type.templates.map((_, index) => ({ type, index })) : [{ type, index: -1 }],
  );
  const title = (e: CatalogEntry) => (e.index < 0 ? e.type.name : e.type.templates[e.index].name);
  const term = s.query.trim().toLowerCase();
  const visible = entries
    .filter((e) =>
      [e.type.name, ...(e.index < 0 ? e.type.templates.map((t) => t.name) : [title(e)])].some((n) =>
        n.toLowerCase().includes(term),
      ),
    )
    .sort(
      (a, b) =>
        (s.order === "notes" ? b.type.notes - a.type.notes : 0) ||
        title(a).localeCompare(title(b)) ||
        a.type.name.localeCompare(b.type.name),
    );
  const current = visible.find((e) => entryKey(e) === s.selected) ?? visible[0];
  const idx =
    current?.index === -1
      ? Math.min(s.index, current.type.templates.length - 1)
      : (current?.index ?? 0);
  function select(e: CatalogEntry) {
    patch({ selected: entryKey(e), index: Math.max(0, e.index) });
    setOpen(true);
  }
  return { source, types, error, s, patch, current, idx, select, visible };
}
