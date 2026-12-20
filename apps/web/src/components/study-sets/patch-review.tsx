import { withCleanup } from "@orbit/react-hooks";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { TableCell, TableRow } from "@orbit/ui/components/ui/table";
import { CardGrid } from "../card-browser/grid/card-grid";
import { useGridOptions } from "../card-browser/grid/grid-options";
import type { CardGridResults, CardSort } from "@orbit/contracts";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import type { PatchDecision, PatchPreview, PatchStatus } from "@orbit/contracts";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { request } from "../../lib/api";
const labels: Record<PatchStatus, string> = {
  unsuspend: "Unsuspend",
  suspend: "Suspend",
  same: "Already matches",
  missing: "Missing",
  ambiguous: "Multiple matches",
};
const size = 50;
const noExtend = () => {};
export function PatchInbox({ refresh }: { refresh: () => void }) {
  const [preview, set] = useState<PatchPreview | null>(null);
  const [error, fail] = useState("");
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return request("studyPatchPreview", {}, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) set(next);
      },
      (e) => {
        if (!controller.signal.aborted) fail(e.message);
      },
    );
  }, []);
  useEffect(() => {
    window.addEventListener("orbit:studyPatch", load);
    void load();
    return () => {
      window.removeEventListener("orbit:studyPatch", load);
      pending.current?.abort();
    };
  }, [load]);
  async function decide(input: PatchDecision) {
    fail("");
    try {
      await request("decideStudyPatch", input);
      if (input.action !== "cancel") refresh();
    } catch (e) {
      fail((e as Error).message);
    }
    await load();
  }
  return preview ? (
    <Review key={preview.token} preview={preview} error={error} decide={decide} />
  ) : error ? (
    <p role="alert">{error}</p>
  ) : null;
}
function Review({
  preview,
  error,
  decide,
}: {
  preview: PatchPreview;
  error: string;
  decide: (input: PatchDecision) => Promise<void>;
}) {
  const { name, rows, token } = preview;
  const [keep, retain] = useState(false);
  const [title, rename] = useState(name);
  const [checked, select] = useState(
    () => new Set(rows.flatMap((row) => (row.id && row.status === "unsuspend" ? [row.id] : []))),
  );
  const [page, go] = useState(0);
  const [saving, wait] = useState(false);
  const [filter, show] = useState<PatchStatus | "all">("all");
  const options = useGridOptions();
  const [sort, order] = useState<CardSort>();
  const [anchor, anchorAt] = useState<number>();
  const filtered = useMemo(
    () => (filter === "all" ? rows : rows.filter((r) => r.status === filter)),
    [rows, filter],
  );
  const { changes, ids, missing } = useMemo(() => {
    const pairs = filtered.flatMap((r) => (r.id ? [{ id: r.id, status: r.status }] : []));
    return {
      changes: new Map(
        pairs.map(({ id, status }) => [
          id,
          {
            label: labels[status],
            enabled: status === "suspend" || status === "unsuspend",
            danger: status === "suspend",
          },
        ]),
      ),
      ids: pairs.map((r) => r.id).sort((a, b) => b - a),
      missing: filtered.filter((r) => !r.id),
    };
  }, [filtered]);
  const unavailable = missing.slice(
    Math.max(0, page * size - ids.length),
    Math.max(0, (page + 1) * size - ids.length),
  );
  const answer = options.reading || options.columns.some((c) => c.key === "answer");
  const [loaded, display] = useState<{ key: string; grid?: CardGridResults; error?: string }>();
  const key = JSON.stringify([filter, sort, page, answer]);
  useEffect(() => {
    if (page * size >= ids.length) return;
    const controller = new AbortController();
    // Native sorting needs the full scope. Default order already matches descending card IDs.
    const members = sort ? ids : ids.slice(page * size, (page + 1) * size);
    request(
      "browseCardGrid",
      {
        query: "cid:" + members.join(","),
        scope: "all",
        page: sort ? page : 0,
        sort,
        includeAnswer: answer,
      },
      controller.signal,
    ).then(
      (grid) => {
        if (!controller.signal.aborted) display({ key, grid });
      },
      (e) => {
        if (!controller.signal.aborted) display({ key, error: e.message });
      },
    );
    return () => controller.abort();
  }, [key, ids, page, sort, answer]);
  const grid =
    page * size >= ids.length
      ? { rows: [], total: 0, page: 0, pageSize: size }
      : loaded?.key === key
        ? loaded.grid
        : undefined;
  function check(cards: number[], on: boolean) {
    if (saving) return;
    select((current) => {
      const next = new Set(current);
      for (const id of cards)
        if (changes.get(id)?.enabled) {
          if (on) next.add(id);
          else next.delete(id);
        }
      return next;
    });
  }
  function checkRow(index: number, extend: boolean) {
    const card = grid?.rows[index];
    if (!card || !changes.get(card.id)?.enabled) return;
    const from = extend && anchor !== undefined ? anchor : index;
    check(
      grid!.rows.slice(Math.min(from, index), Math.max(from, index) + 1).map((r) => r.id),
      !checked.has(card.id),
    );
    anchorAt(index);
  }
  const suspending = rows.filter((r) => r.status === "suspend" && r.id && checked.has(r.id)).length;
  const restoring = checked.size - suspending;
  const label =
    suspending && restoring
      ? "Unsuspend " + restoring + " and suspend " + suspending
      : suspending
        ? "Suspend " + suspending
        : restoring
          ? "Unsuspend " + restoring
          : "Apply changes";
  async function submit(input: PatchDecision) {
    if (saving) return;
    wait(true);
    await withCleanup(
      async () => {
        await decide(input);
      },
      () => {
        wait(false);
      },
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void submit({ action: "cancel", token });
      }}
    >
      <DialogContent className="flex h-[min(90dvh,820px)] max-h-[94dvh] flex-col gap-3 overflow-y-auto sm:max-w-[min(1100px,94vw)]">
        <DialogHeader>
          <DialogTitle>Review study set</DialogTitle>
          <DialogDescription>
            {rows.length.toLocaleString()} cards · Save the full set for later or apply only the
            changes you choose.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="min-w-36 flex-1"
            aria-label="Study set name"
            value={title}
            maxLength={180}
            onChange={(e) => rename(e.target.value)}
          />
          {checked.size > 0 && (
            <FieldLabel className="text-control font-normal">
              <Checkbox disabled={saving} checked={keep} onCheckedChange={retain} />
              Keep set when applying
            </FieldLabel>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {(["all", ...Object.keys(labels)] as (PatchStatus | "all")[]).map((key) => {
            const count = key === "all" ? rows.length : rows.filter((r) => r.status === key).length;
            return (
              count > 0 && (
                <Button
                  key={key}
                  size="sm"
                  variant={filter === key ? "secondary" : "ghost"}
                  aria-pressed={filter === key}
                  onClick={() => {
                    show(key);
                    anchorAt(undefined);
                    go(0);
                  }}
                >
                  {key === "all" ? "All" : labels[key]} · {count}
                </Button>
              )
            );
          })}
          <div className="ml-auto">{options.menu}</div>
        </div>
        <div className="study-review-grid browser-content @container flex min-h-32 flex-1 flex-col overflow-hidden rounded-lg border [&>.grid-scroll]:m-0! [&>.grid-scroll]:max-w-full! [&>.grid-scroll]:flex-1">
          {grid ? (
            <CardGrid
              key={key}
              options={options}
              result={{ ...grid, page: 0, total: grid.rows.length }}
              disabled={saving}
              review={{
                changes,
                missingCount: unavailable.length,
                unavailable: unavailable.map((row, i) => (
                  <TableRow key={i}>
                    <TableCell className="grid-check">
                      <Checkbox disabled aria-label={labels[row.status]} />
                    </TableCell>
                    <TableCell className="px-2 text-control text-muted-foreground">
                      {labels[row.status]}
                    </TableCell>
                    <TableCell
                      colSpan={options.columns.length}
                      className="truncate px-2 text-control text-muted-foreground"
                    >
                      Card {row.ordinal} · {row.title}
                    </TableCell>
                  </TableRow>
                )),
              }}
              sort={sort}
              sortBy={(column) => {
                order({
                  column,
                  direction: sort?.column === column && sort.direction === "asc" ? "desc" : "asc",
                });
                anchorAt(undefined);
                go(0);
              }}
              checked={checked}
              check={check}
              checkRow={checkRow}
              select={(id) => check([id], !checked.has(id))}
              wide
              flagLabels={{}}
              extend={noExtend}
            />
          ) : (
            <p role="status" className="p-4 text-control">
              {(loaded?.key === key && loaded.error) || "Loading cards…"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <span className="mr-auto">{checked.size} changes selected</span>
          <Button size="xs" variant="ghost" onClick={() => select(new Set())}>
            Clear selection
          </Button>
          {filtered.length > size && (
            <>
              <Button
                variant="outline"
                size="xs"
                disabled={!page}
                onClick={() => {
                  go(page - 1);
                  anchorAt(undefined);
                }}
              >
                Previous
              </Button>
              {page + 1} / {Math.ceil(filtered.length / size)}
              <Button
                variant="outline"
                size="xs"
                disabled={(page + 1) * size >= filtered.length}
                onClick={() => {
                  go(page + 1);
                  anchorAt(undefined);
                }}
              >
                Next
              </Button>
            </>
          )}
        </div>
        {rows.every((row) => !row.id) && (
          <p className="text-control">
            Import the corresponding deck first, or save the set to match these cards later.
          </p>
        )}
        {error && (
          <p role="alert" className="text-control text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="flex-wrap">
          <Button
            variant="ghost"
            disabled={saving}
            action={() => submit({ action: "cancel", token })}
          >
            Cancel
          </Button>
          {(!keep || !checked.size) && (
            <Button
              variant="outline"
              disabled={saving || !title.trim()}
              action={() => submit({ action: "save", name: title, token })}
            >
              Save set
            </Button>
          )}
          <Button
            disabled={!checked.size || saving || !grid || (keep && !title.trim())}
            action={() =>
              submit({
                action: "apply",
                ids: [...checked],
                token,
                keepAs: keep ? title : undefined,
              })
            }
          >
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
