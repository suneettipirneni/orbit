import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FolderPlus, Share, Ellipsis, X, CalendarDays, Play } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@orbit/ui/components/ui/dropdown-menu";
import type { Commands, SetScope } from "@orbit/contracts";
import { useShelfReport } from "./use-shelf-report";
import { request } from "../../lib/api";
import type { CardBatch } from "../card-browser/use-card-batch";
import type { CardSearch } from "../card-browser/use-card-search";

import { StudySetDialog, type SetDialog, type Operation } from "./study-set-dialog";
import { loadStudySet, type Source, type Info, type StudySetEntry } from "./study-set-actions";
export type { StudySetEntry } from "./study-set-actions";
export function useStudySets(
  search: CardSearch,
  draft: string,
  batch: CardBatch,
  change: (next: CardSearch) => void,
  desktop: boolean,
  initial?: StudySetEntry,
) {
  const { data: info, error: loadError } = useShelfReport();
  const [source, set] = useState<Source | undefined>(initial === "new" ? undefined : initial);
  const [picking, setPicking] = useState(initial === "new");
  const [actionError, fail] = useState("");
  const error = actionError || loadError;
  const [busy, wait] = useState(false);
  const [dialog, open] = useState<SetDialog>();
  const requestId = useRef(0);
  const active =
    source && (search.query === source.prefix || search.query.startsWith(source.prefix + " "))
      ? source
      : undefined;
  const recent = active?.id === "recent";
  const snapshot = active?.id === "timeline";
  const title = snapshot
    ? "Time Machine"
    : recent
      ? active.from === info?.today && !active.to
        ? "Unsuspended today"
        : "Recent unsuspensions"
      : info?.sets.find((s) => s.id === active?.id)?.name;
  const refreshResult = useEffectEvent(
    (previous: Source, data: Commands["studySetCards"]["output"]) => {
      if (active !== previous) return;
      const prefix = "cid:" + (data.ids.join(",") || "0");
      set({ ...active, ...data, prefix });
      if (prefix !== active.prefix)
        change({ ...search, query: prefix + search.query.slice(active.prefix.length), page: 0 });
    },
  );
  const readScope = useEffectEvent(async (next: Info, signal: AbortSignal) => {
    if (!active || snapshot) return;
    const { id, from, to } = active;
    const deleted = !recent && !next.sets.some((item) => item.id === id);
    const data = deleted
      ? undefined
      : await request("studySetCards", { id, from, to, collectionId: next.collectionId }, signal);
    return { previous: active, data };
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    if (!info) return;
    readScope(info, signal)
      .then((result) => {
        if (!result || signal.aborted) return;
        const { previous, data } = result;
        if (data) return refreshResult(previous, data);
        // Never let a deleted set filter expand to the entire collection.
        refreshResult(previous, { ids: [], suspended: 0, missing: 0, batches: [] });
        open(undefined);
        fail("This set was deleted. You can restore it from Study sets.");
      })
      .catch((e) => {
        if (!signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [info]);
  function exit() {
    ++requestId.current;
    set(undefined);
    change({ ...search, page: 0, query: "", scope: "all" });
  }
  async function browse(scope: SetScope) {
    if (!info) return;
    const ticket = ++requestId.current;
    fail("");
    try {
      const data = await loadStudySet(info.collectionId, scope);
      if (ticket !== requestId.current) return;
      setPicking(false);
      set(data);
      change({ ...search, mode: "cards", page: 0, query: data.prefix, scope: "all" });
    } catch (e) {
      fail((e as Error).message);
    }
  }
  function show(op: Operation, ids: number[] = []) {
    fail("");
    open({ op, ids });
  }
  function strip(term: string) {
    if (!active || !term.startsWith(active.prefix)) return term;
    const rest = term.slice(active.prefix.length).trimStart();
    return rest.startsWith("(") && rest.endsWith(")") ? rest.slice(1, -1) : rest;
  }
  const wrap = (term: string) => (active ? active.prefix + (term ? " (" + term + ")" : "") : term);
  const disabled = busy || batch.saving || !batch.cardIds?.size;
  const selection = info && (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled}
        aria-label="Add to set"
        title="Add to set"
        className="batch-secondary-action"
        onClick={() => show("save", [...batch.cardIds!])}
      >
        <FolderPlus />
        <span>Add to set</span>
      </Button>
      {desktop && (
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          aria-label="Share"
          title="Share"
          className="batch-secondary-action"
          onClick={() => show("share", [...batch.cardIds!])}
        >
          <Share />
          <span>Share</span>
        </Button>
      )}
      {active && !recent && !snapshot && (
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() => show("remove", [...batch.cardIds!])}
        >
          Remove from set
        </Button>
      )}
    </>
  );
  const panel = (
    <>
      {picking && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/40 px-3 py-1.5 text-control">
          <span>
            Check cards, then choose <strong>Add to set</strong> to name your new study set.
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Dismiss instructions"
            onClick={() => setPicking(false)}
          >
            <X />
          </Button>
        </div>
      )}
      {active && (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-t px-3 py-1.5 text-control">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Leave study set"
            disabled={batch.saving}
            onClick={exit}
          >
            <X />
          </Button>
          <div className="mr-auto min-w-0 flex-1 basis-32">
            <strong className="block truncate">{title}</strong>
            <span className="text-caption text-muted-foreground">
              {active.ids.length.toLocaleString()} cards
              {active.suspended ? " · " + active.suspended + " suspended" : ""}
              {active.missing ? " · " + active.missing + " unavailable" : ""}
            </span>
          </div>
          {recent && (
            <Button size="sm" variant="ghost" onClick={() => show("dates")}>
              <CalendarDays />
              Time range
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={!active.ids.length || batch.saving}
            onClick={() => window.dispatchEvent(new CustomEvent("orbit:studySearch"))}
          >
            <Play />
            Study
          </Button>
          {desktop && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!active.ids.length || batch.saving}
              onClick={() => show("share", active.ids)}
            >
              <Share />
              Share all
            </Button>
          )}
          {!snapshot && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon-sm" aria-label="Study set options" />}
              >
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {recent ? (
                  <DropdownMenuItem onClick={() => show("clear")}>Clear history…</DropdownMenuItem>
                ) : (
                  <>
                    <DropdownMenuItem onClick={() => show("rename")}>Rename…</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => show("delete")}>Delete set…</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      {error && !dialog && (
        <p role="alert" className="px-3 text-destructive">
          {error}
        </p>
      )}
      {dialog && info && (
        <StudySetDialog
          key={dialog.op}
          dialog={dialog}
          busy={busy}
          wait={wait}
          info={info}
          active={active}
          title={title}
          mode={search.mode}
          error={error}
          fail={fail}
          close={() => open(undefined)}
          browse={browse}
          batch={batch}
          exit={exit}
        />
      )}
    </>
  );
  return {
    title,
    info,
    active,
    panel,
    selection,
    query: strip(search.query),
    draft: strip(draft),
    wrap,
    cancelPending() {
      ++requestId.current;
    },
    openSource: (id: string) => browse({ id, from: id === "recent" ? info?.today : undefined }),
  };
}
