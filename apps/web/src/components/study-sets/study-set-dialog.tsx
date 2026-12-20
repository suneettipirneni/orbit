import { withCleanup } from "@orbit/react-hooks";
import { SelectField } from "@orbit/ui/components/select-field";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { useState } from "react";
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
import type { SetScope, SetChange } from "@orbit/contracts";
import { request } from "../../lib/api";
import type { CardBatch } from "../card-browser/use-card-batch";
import type { CardSearch } from "../card-browser/use-card-search";

import { type Info, type Source, shareCards } from "./study-set-actions";
export type Operation = "save" | "share" | "rename" | "delete" | "remove" | "dates" | "clear";
const titles = {
  save: "Add to study set",
  share: "Share for study",
  rename: "Rename study set",
  delete: "Delete study set",
  remove: "Remove from set",
  dates: "Recent unsuspensions",
  clear: "Clear recent unsuspensions",
} satisfies Record<Operation, string>;
function localDate(value: number) {
  const date = new Date(value);
  return new Date(value - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export interface SetDialog {
  /** Operation the dialog will perform. */
  op: Operation;
  /** Identifiers included in this selection. */
  ids: number[];
}

interface StudySetDialogProps {
  /** Active dialog and its input. */
  dialog: SetDialog;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Reports whether the dialog is waiting for an operation. */
  wait: (busy: boolean) => void;
  /** Snapshot used to populate the details view. */
  info: Info;
  /** Current selection in the study set dialog. */
  active?: Source;
  /** Heading shown to the user. */
  title?: string;
  /** Determines how to interpret the current input. */
  mode: CardSearch["mode"];
  /** Failure to report for the current operation. */
  error?: string;
  /** Reports an error to the surrounding view. */
  fail: (message: string) => void;
  /** Dismisses the current surface. */
  close: () => void;
  /** Opens the matching cards in the browser. */
  browse: (scope: SetScope) => Promise<void>;
  /** Group of records to process together. */
  batch: CardBatch;
  /** Leaves the current view. */
  exit: () => void;
}

export function StudySetDialog({
  dialog,
  busy,
  wait,
  info,
  active,
  title,
  mode,
  error,
  fail,
  close,
  browse,
  batch,
  exit,
}: StudySetDialogProps) {
  const { op, ids } = dialog;
  const [name, rename] = useState(() =>
    op === "rename" ? (title ?? "") : op === "share" ? title || "Selected cards" : "",
  );
  const [target, choose] = useState("");
  const [from, start] = useState(() => localDate(active?.from ?? info.today ?? Date.now()));
  const [to, end] = useState(() => localDate(active?.to ?? Date.now()));

  const count = ids.length;
  const cards = count.toLocaleString() + (count === 1 ? " card" : " cards");
  async function submit() {
    if (busy) return;

    const { collectionId } = info;
    wait(true);
    fail("");
    await withCleanup(
      async () => {
        try {
          if (op === "share") {
            const result = await shareCards(info, name, ids);
            if (!result.saved) return;
            batch.dispatch({ type: "saved", message: "Shared " + cards + " in " + result.name });
          } else if (op === "dates") {
            if (!from || !to || from > to) return fail("Choose a valid date range.");
            await browse({ id: "recent", from: Date.parse(from), to: Date.parse(to) + 59999 });
          } else {
            let input: SetChange;
            if (op === "save")
              input = target
                ? { action: "add", id: target, ids, collectionId }
                : { action: "create", collectionId, name, ids };
            else if (op === "clear") input = { action: "clear", collectionId };
            else if (active) input = { action: op, collectionId, id: active.id, name, ids };
            else return fail("Open a set first.");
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
          close();
        } catch (e) {
          fail((e as Error).message);
        }
      },
      () => {
        wait(false);
      },
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !busy) {
          close();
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
                  (mode === "notes"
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
              <Input type="datetime-local" value={from} onChange={(e) => start(e.target.value)} />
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
                      close();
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
              close();
              fail("");
            }}
          >
            Cancel
          </Button>
          <Button
            action={submit}
            disabled={
              busy ||
              (!name.trim() && ((!target && op === "save") || op === "share" || op === "rename"))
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
  );
}
