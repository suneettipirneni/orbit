import { SelectField } from "@orbit/ui/components/select-field";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FolderPlus, Share, Ellipsis, X, CalendarDays, Play } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import {
  Dialog,
  DialogHeader,
  DialogDescription,
  DialogContent,
  DialogTitle,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@orbit/ui/components/ui/dropdown-menu";
import type { Commands, SetScope, SetChange } from "@orbit/contracts";
import { useShelfReport } from "./use-shelf-report";
import { request } from "../../lib/api";
import type { CardBatch } from "../card-browser/use-card-batch";
import type { CardSearch } from "../card-browser/use-card-search";
type Info = Commands["studySets"]["output"];
type Source = Commands["studySetCards"]["output"] & SetScope & { prefix: string };
export type StudySetEntry = Source | "new";
export async function loadStudySet(
  collectionId: string,
  scope: SetScope,
  signal?: AbortSignal,
): Promise<Source> {
  const data = await request("studySetCards", { collectionId, ...scope }, signal);
  return { ...scope, ...data, prefix: "cid:" + (data.ids.join(",") || "0") };
}
export function shareCards(
  { profile, collectionId }: Pick<Info, "profile" | "collectionId">,
  name: string,
  ids: number[],
) {
  return request("exportFile", {
    profile,
    format: "ankipatch",
    selection: { mode: "cards", ids },
    include: [],
    patch: { name, exact: false, collectionId },
  });
}
type Operation = "save" | "share" | "rename" | "delete" | "remove" | "dates" | "clear";
const titles = {
  save: "Add to study set",
  share: "Share for study",
  rename: "Rename study set",
  delete: "Delete study set",
  remove: "Remove from set",
  dates: "Recent unsuspensions",
  clear: "Clear recent unsuspensions",
};
function localDate(value: number) {
  const date = new Date(value);
  return new Date(value - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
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
  const [dialog, open] = useState<{ op: Operation; ids: number[] }>();
  const [name, rename] = useState("");
  const [target, choose] = useState("");
  const [from, start] = useState("");
  const [to, end] = useState("");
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
    if (!info) return;
    const controller = new AbortController();
    const { signal } = controller;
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
    rename(op === "rename" ? (title ?? "") : op === "share" ? title || "Selected cards" : "");
    choose("");
    start(localDate(active?.from ?? info?.today ?? Date.now()));
    end(localDate(active?.to ?? Date.now()));
    open({ op, ids });
  }
  const op = dialog?.op;
  const count = dialog?.ids.length ?? 0;
  const cards = count.toLocaleString() + (count === 1 ? " card" : " cards");
  async function submit() {
    if (!dialog || !info || busy) return;
    const { ids, op } = dialog;
    const { collectionId } = info;
    wait(true);
    fail("");
    try {
      if (op === "share") {
        const result = await shareCards(info, name, ids);
        if (!result.saved) return;
        batch.dispatch({ type: "saved", message: "Shared " + cards + " in " + result.name });
      } else if (op === "dates") {
        if (!from || !to || from > to) throw Error("Choose a valid date range.");
        await browse({ id: "recent", from: Date.parse(from), to: Date.parse(to) + 59999 });
      } else {
        let input: SetChange;
        if (op === "save")
          input = target
            ? { action: "add", id: target, ids, collectionId }
            : { action: "create", collectionId, name, ids };
        else if (op === "clear") input = { action: "clear", collectionId };
        else if (active) input = { action: op, collectionId, id: active.id, name, ids };
        else throw Error("Open a set first.");
        const id = await request("editStudySet", input);
        batch.dispatch({
          type: "saved",
          message:
            op === "save"
              ? "Added " + cards + " to study set."
              : op === "remove"
                ? "Removed " + cards + " from set."
                : "",
        });
        if (op === "delete" || op === "clear") exit();
        else if (id && op !== "rename") await browse({ id });
      }
      open(undefined);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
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
      {op && info && (
        <Dialog
          open
          onOpenChange={(value) => {
            if (!value && !busy) {
              open(undefined);
              fail("");
            }
          }}
        >
          <DialogContent className="flex max-h-[88dvh] flex-col overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{titles[op]}</DialogTitle>
              <DialogDescription>
                {op === "share"
                  ? "Suggest unsuspending " +
                    cards +
                    " in a classmate’s collection. Only card references are shared. Your cards stay as they are."
                  : op === "save"
                    ? cards +
                      (search.mode === "notes"
                        ? " including sibling cards."
                        : " will stay in their current decks.")
                    : op === "dates"
                      ? "Choose a time range or a batch from the past 30 days. Only changes made in Orbit are recorded."
                      : op === "clear"
                        ? "Remove manual unsuspensions from Time Machine. Other history, saved sets and cards stay intact."
                        : op === "delete"
                          ? "Delete “" + title + "”? All cards stay in their decks."
                          : op === "remove"
                            ? "Remove " +
                              cards +
                              " from “" +
                              title +
                              "”? All cards stay in their decks."
                            : "Choose a new name for this set."}
              </DialogDescription>
            </DialogHeader>
            {op === "save" && info.sets.length > 0 && (
              <SelectField
                aria-label="Destination set"
                value={target}
                onValueChange={choose}
                items={[
                  { value: "", label: "New study set" },
                  ...info.sets.map((s) => ({ value: s.id, label: s.name + " · " + s.count })),
                ]}
              />
            )}
            {(op === "rename" || op === "share" || (op === "save" && !target)) && (
              <FieldLabel className="grid w-full gap-2 text-control">
                {op === "share" ? "File name" : "Set name"}
                <Input
                  autoFocus
                  maxLength={180}
                  value={name}
                  placeholder="e.g. Renal physiology"
                  onChange={(e) => rename(e.target.value)}
                />
                {op === "share" && (
                  <span className="break-all text-caption text-muted-foreground">
                    {name.trim()}.ankipatch
                  </span>
                )}
              </FieldLabel>
            )}
            {op === "dates" && (
              <>
                <FieldLabel className="grid w-full gap-1 text-control">
                  From
                  <Input
                    type="datetime-local"
                    value={from}
                    onChange={(e) => start(e.target.value)}
                  />
                </FieldLabel>
                <FieldLabel className="grid w-full gap-1 text-control">
                  Through
                  <Input type="datetime-local" value={to} onChange={(e) => end(e.target.value)} />
                </FieldLabel>
                {active?.batches.length ? (
                  <div className="max-h-40 shrink-0 overflow-auto rounded-lg border p-1">
                    {active.batches.map((b) => (
                      <Button
                        key={b.time}
                        className="w-full justify-between"
                        size="sm"
                        variant="ghost"
                        action={async () => {
                          await browse({ id: "recent", from: b.time, to: b.time });
                          open(undefined);
                        }}
                      >
                        {new Date(b.time).toLocaleString()}
                        <span>{b.count} cards</span>
                      </Button>
                    ))}
                  </div>
                ) : null}
              </>
            )}
            {error && (
              <p className="text-control text-destructive" role="alert">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  open(undefined);
                  fail("");
                }}
              >
                Cancel
              </Button>
              <Button
                action={submit}
                disabled={
                  busy ||
                  (!name.trim() &&
                    ((!target && op === "save") || op === "share" || op === "rename"))
                }
              >
                {op === "save"
                  ? target
                    ? "Add cards"
                    : "Create set"
                  : op === "share"
                    ? "Save file…"
                    : op === "dates"
                      ? "Show cards"
                      : op === "delete"
                        ? "Delete set"
                        : op === "remove"
                          ? "Remove"
                          : op === "clear"
                            ? "Clear history"
                            : "Save"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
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
