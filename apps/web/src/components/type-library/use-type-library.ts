import { useReducer } from "react";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { entryKey, type CatalogEntry } from "./catalog-entry";
import type { SortOrder } from "./library-toolbar";
const load = (_: unknown, signal?: AbortSignal) => request("typeCatalog", {}, signal);
export interface TypeChange {
  message: string;
  ticket?: string;
  undo: "undoRestoreType" | "undoDeleteType";
}
interface State {
  templates: boolean;
  list: boolean;
  order: SortOrder;
  query: string;
  selected?: string;
  index: number;
  modal?: "create" | "fields" | "edit" | "add" | "delete" | "latex" | "restore";
  target?: CatalogEntry;
  change?: TypeChange;
}
export function useTypeLibrary(profile: string, revision: number, setOpen: (b: boolean) => void) {
  const { source, fields: types, error } = useBrowserDetails(load, profile, revision);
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
