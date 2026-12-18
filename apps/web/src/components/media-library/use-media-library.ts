import { useButtonAction } from "@orbit/react-hooks";
import { useMediaStatus } from "@orbit/sync-client/react";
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
  error: string;
  revision: number;
}
const initial: State = {
  query: "",
  kind: "All",
  sort: "name",
  list: false,
  page: 0,
  error: "",
  revision: 0,
};
const listFiles = (profile: string, signal?: AbortSignal) =>
  request("listMedia", { profile }, signal);
const pageSize = 12;
export function useMediaLibrary(
  profile: string,
  revision: number,
  setOpen: (open: boolean) => void,
  checked: (report: MediaCheck) => void,
) {
  const { pending: busy, run: execute } = useButtonAction();
  const [s, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    initial,
  );
  const installed = useMediaStatus((state) => state.revision ?? 0);
  const { source, fields, error } = useBrowserDetails(
    listFiles,
    profile,
    [revision, s.revision, installed].join(":"),
  );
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
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        const name = replace
          ? await request(
              "replaceMedia",
              { profile, name: replace.name, version: replace.version },
              signal,
            )
          : await request("addMedia", { profile }, signal);
        if (name) {
          patch({ query: "", kind: "All", selected: name, locate: name, revision: s.revision + 1 });
          setOpen(true);
        }
      } catch (e) {
        patch({ error: (e as Error).message, revision: s.revision + 1 });
      }
    });
  }
  async function check() {
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        checked(await request("mediaCheck", {}, signal));
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return {
    s: { ...s, busy },
    patch,
    source,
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
