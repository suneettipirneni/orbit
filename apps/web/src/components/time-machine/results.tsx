import { SelectField } from "@orbit/ui/components/select-field";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { useState } from "react";
import { useAsyncRead } from "@orbit/react-hooks";
import { ChangeSearch } from "./change-filters";
import { parseChangeQuery } from "./change-query";
import { type Comparison, type SetSummary } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { FolderPlus, History, Share, CheckCircle2 } from "lucide-react";
import { request } from "../../lib/api";
import { shareCards } from "../study-sets/study-set-actions";
import { ChangesGrid } from "./changes-grid";

const noCards: number[] = [];
async function compare(input: Comparison, signal: AbortSignal) {
  await new Promise<void>((resolve) => setTimeout(resolve, 80));
  signal.throwIfAborted();
  const condition = parseChangeQuery(input.query);
  return {
    input,
    ...(await request(
      "compareTime",
      condition ? { ...input, condition, query: "" } : input,
      signal,
    )),
  };
}
function readMembers(input: { collectionId: string; id: string }, signal: AbortSignal) {
  return request("studySetCards", input, signal);
}
function cardCount(n: number) {
  return n.toLocaleString() + (n === 1 ? " card" : " cards");
}
interface ResultsProps {
  /** Input supplied to this operation. */
  input: Comparison;
  /** Narrows the results to matching items. */
  filter: (input: Comparison) => void;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Opens the matching cards in the browser. */
  browse: (ids: number[]) => void;
  /** Content to show when there are no matching items. */
  empty: boolean;
  /** Study sets available to the current profile. */
  sets: SetSummary[];
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Restricts the view to the selected source. */
  scopeTo: (id: string) => void;
}

export function Results({
  input,
  filter,
  profile,
  desktop,
  browse,
  empty,
  sets,
  refresh,
  scopeTo,
}: ResultsProps) {
  const { data, error } = useAsyncRead(compare, input, undefined, { keepPrevious: true });
  const pending = !error && input !== data?.input;
  const [message, notify] = useState("");
  const [dialog, open] = useState<"save" | "share">();
  const [target, choose] = useState("");
  const [saved, keep] = useState<string>();
  const [name, rename] = useState("");
  const [failure, fail] = useState("");
  const { category, mode, query, page, collectionId } = input;
  const categories = Object.entries({
    All: 0,
    ...data?.counts,
    [category]: data?.counts[category] ?? 0,
  });
  const shown = data?.input ?? input;
  const singleDay = new Date(shown.from).toDateString() === new Date(shown.to).toDateString();
  const ids = data?.ids ?? noCards;
  const cards = cardCount(ids.length);
  const destination = { collectionId, id: target };
  const members = useAsyncRead(readMembers, destination, undefined, {
    enabled: dialog === "save" && !!target,
  });
  function getAdditions() {
    if (!target) return ids;
    if (!members.data) return [];
    const present = new Set(members.data.ids);
    return ids.filter((id) => !present.has(id));
  }
  const additions = getAdditions();
  const skipped = ids.length - additions.length;
  function update(changes: Partial<Comparison>) {
    notify("");
    keep(undefined);
    filter({ ...input, page: 0, ...changes });
  }
  function show(action: "save" | "share") {
    fail("");
    choose("");
    rename(
      (category === "All" ? "Changes" : category) +
        " · " +
        new Date(input.from).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    );
    open(action);
  }
  async function save() {
    try {
      if (dialog === "save") {
        const id = await request(
          "editStudySet",
          target
            ? { action: "add", collectionId, ids: additions, id: target }
            : { action: "create", collectionId, ids, name },
        );
        const title = sets.find((s) => s.id === target)?.name ?? name;
        keep(id ?? undefined);
        notify(
          target
            ? "Added " + cardCount(additions.length) + " to " + title
            : "Saved " + cards + " in " + title,
        );
        refresh();
      } else {
        const file = await shareCards({ profile, collectionId }, name, ids);
        if (!file.saved) return;
        keep(undefined);
        notify("Shared " + cards + " in " + file.name);
      }
      open(undefined);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <div className="tm-results" data-single-day={singleDay} aria-busy={pending}>
      <div className="tm-tools">
        <ViewSwitch
          label="Comparison view"
          value={mode}
          options={(
            [
              { value: "changes", label: "Net changes" },
              { value: "events", label: "All events" },
            ] as const
          ).map((m) => ({
            ...m,
            label: (
              <>
                {m.label}
                <span className="text-muted-foreground tabular-nums">
                  {data?.[m.value].toLocaleString()}
                </span>
              </>
            ),
          }))}
          onChange={(mode) => update({ mode })}
        />
        <ChangeSearch query={query} submit={(query) => update({ query })} />
        <SelectField
          className="tm-change-select"
          size="sm"
          aria-label="Change type"
          value={category}
          items={categories.map(([label, count]) => ({
            value: label,
            label: label + " · " + count.toLocaleString(),
          }))}
          onValueChange={(category) => update({ category })}
        />
        <div className="tm-actions" inert={pending || !!error}>
          <Button size="sm" variant="outline" disabled={!ids.length} onClick={() => browse(ids)}>
            <span>
              Browse<span className="@max-[345px]:sr-only"> {cards}</span>
            </span>
          </Button>
          {desktop && (
            <Button
              size="sm"
              variant="outline"
              disabled={!ids.length}
              title="Share"
              onClick={() => show("share")}
            >
              <Share />
              <span className="@max-[410px]:sr-only">Share</span>
            </Button>
          )}
          <Button
            size="sm"
            className="!text-white"
            disabled={!ids.length}
            onClick={() => show("save")}
          >
            <FolderPlus /> Add to study set
          </Button>
        </div>
        <div className="tm-filters">
          {categories.map(([label, count]) => (
            <Button
              size="xs"
              key={label}
              variant={label === category ? "secondary" : "ghost"}
              className="tm-filter"
              aria-label={label + " · " + count.toLocaleString()}
              aria-pressed={category === label}
              onClick={() => update({ category: label })}
            >
              {label} · {count.toLocaleString()}
            </Button>
          ))}
        </div>
      </div>
      {message && (
        <div className="flex flex-wrap gap-2 items-center text-control" role="status">
          <CheckCircle2 className="text-emerald-600 size-4" />
          <span className="truncate">{message}</span>
          {saved && (
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                scopeTo(saved);
                notify("");
              }}
            >
              View history
            </Button>
          )}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : !data ? (
        <p role="status" className="p-4 text-control">
          Comparing…
        </p>
      ) : !data.total ? (
        <div className="flex flex-col items-center gap-2 border-t py-10 text-center">
          <History className="size-7 text-action" />
          <h2 className="text-object font-semibold">
            {empty
              ? "No recorded changes"
              : query || category !== "All"
                ? "No matching changes"
                : data.events
                  ? "No net changes"
                  : "No activity in this period"}
          </h2>
          <p className="max-w-md text-control text-muted-foreground">
            {empty
              ? "Edit a note, flag a card or study a deck. Come back to compare what changed."
              : query || category !== "All"
                ? "Try a different search or change type."
                : data.events
                  ? "The changes canceled out. Choose All events to see each step."
                  : "Try a wider range or an earlier time."}
          </p>
          {(query || category !== "All") && (
            <Button variant="outline" onClick={() => update({ query: "", category: "All" })}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <p className="sr-only" role="status">
            {data.total.toLocaleString()} {mode === "events" ? "events" : "changes"} · {cards}{" "}
            available in this collection
          </p>
          <ChangesGrid
            rows={data.rows}
            comparison={shown}
            pending={pending}
            browse={browse}
            singleDay={singleDay}
          />
          {data.total > data.pageSize && (
            <div className="browser-paging" inert={pending}>
              <span>
                {(page * data.pageSize + 1).toLocaleString()}–
                {Math.min((page + 1) * data.pageSize, data.total).toLocaleString()} of{" "}
                {data.total.toLocaleString()}
              </span>
              <Button variant="outline" disabled={!page} onClick={() => update({ page: page - 1 })}>
                Previous
              </Button>
              {page + 1} / {Math.ceil(data.total / data.pageSize)}
              <Button
                variant="outline"
                disabled={(page + 1) * data.pageSize >= data.total}
                onClick={() => update({ page: page + 1 })}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
      {dialog && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) open(undefined);
          }}
        >
          <DialogContent className="grid-cols-1 max-h-[90dvh] overflow-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {dialog === "share" ? "Share for study" : "Add to study set"}
              </DialogTitle>
              <DialogDescription>
                {dialog === "share"
                  ? "Suggest unsuspending " +
                    cards +
                    ". Only card references and the proposed states are shared."
                  : "Save " + cards + " from this comparison."}
              </DialogDescription>
            </DialogHeader>
            {dialog === "save" && sets.length > 0 && (
              <FieldLabel className="grid grid-cols-1 w-full min-w-0 gap-1 text-control">
                Destination
                <SelectField
                  aria-label="Destination set"
                  className="min-w-0 w-full max-w-full"
                  title={sets.find((set) => set.id === target)?.name}
                  value={target}
                  onValueChange={choose}
                  items={[
                    { label: "New study set", value: "" },
                    ...sets.map((s) => ({ label: s.name + " · " + s.count, value: s.id })),
                  ]}
                />
              </FieldLabel>
            )}
            {target && (
              <p role="status" className="text-control text-muted-foreground">
                {members.error ??
                  (!members.data
                    ? "Checking cards…"
                    : !additions.length
                      ? "All matching cards are already in this set."
                      : cardCount(additions.length) +
                        " to add" +
                        (skipped ? " · " + skipped.toLocaleString() + " already in this set" : ""))}
              </p>
            )}
            {!target && (
              <FieldLabel className="grid w-full gap-1 text-control">
                {dialog === "save" ? "Set name" : "File name"}
                <Input
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  aria-label="Set name"
                  maxLength={180}
                />
              </FieldLabel>
            )}
            {failure && (
              <p role="alert" className="text-destructive">
                {failure}
              </p>
            )}
            <DialogFooter className="flex-row justify-end">
              <Button variant="ghost" onClick={() => open(undefined)}>
                Cancel
              </Button>
              <Button disabled={(!target && !name.trim()) || !additions.length} action={save}>
                {dialog === "share" ? "Save file…" : target ? "Add cards" : "Create set"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
