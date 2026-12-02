import { useReducer } from "react";
import type { MediaCheck, MediaFile } from "@orbit/contracts";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import type { KindFilter, MediaSort } from "./media-toolbar";
interface State {
  query: string;
  kind: KindFilter;
  sort: MediaSort;
  list: boolean;
  page: number;
  selected?: string;
  locate?: string;
  busy: boolean;
  error: string;
  revision: number;
}
const initial: State = {
  query: "",
  kind: "All",
  sort: "name",
  list: false,
  page: 0,
  busy: false,
  error: "",
  revision: 0,
};
const listFiles = (profile: string) => request("listMedia", { profile });
const pageSize = 12;
export function useMediaLibrary(
  profile: string,
  revision: number,
  setOpen: (open: boolean) => void,
  checked: (report: MediaCheck) => void,
) {
  const [s, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    initial,
  );
  const { fields, error } = useBrowserDetails(listFiles, profile, revision + s.revision);
  const files = fields ?? [];
  const filtered = files.filter(
    (f) =>
      (s.kind === "All" || f.kind === s.kind) &&
      f.name.toLowerCase().includes(s.query.toLowerCase()),
  );
  if (s.sort !== "name")
    filtered.sort((a, b) => (s.sort === "size" ? b.size - a.size : b.modified - a.modified));
  const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const page = s.locate
    ? Math.max(0, Math.floor(filtered.findIndex((f) => f.name === s.locate) / pageSize))
    : Math.min(last, s.page);
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const chosen = visible.find((f) => f.name === s.selected) ?? visible[0];
  function change(update: Partial<State>) {
    patch({ page: 0, locate: undefined, selected: undefined, ...update });
  }
  async function pick(replace?: MediaFile) {
    if (s.busy) return;
    patch({ busy: true, error: "" });
    try {
      const name = replace
        ? await request("replaceMedia", { profile, name: replace.name, version: replace.version })
        : await request("addMedia", { profile });
      if (name) {
        patch({ query: "", kind: "All", selected: name, locate: name, revision: s.revision + 1 });
        setOpen(true);
      }
    } catch (e) {
      patch({ error: (e as Error).message, revision: s.revision + 1 });
    } finally {
      patch({ busy: false });
    }
  }
  async function check() {
    if (s.busy) return;
    patch({ busy: true, error: "" });
    try {
      checked(await request("mediaCheck", {}));
    } catch (e) {
      patch({ error: (e as Error).message });
    } finally {
      patch({ busy: false });
    }
  }
  return {
    s,
    patch,
    loaded: !!fields,
    error,
    files,
    filtered,
    visible,
    chosen,
    last,
    page,
    pageSize,
    change,
    pick,
    check,
  };
}
