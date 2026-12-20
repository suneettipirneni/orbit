import { countLabel } from "./count-label";
import { useState } from "react";
import type { EmptyCardReport } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@orbit/ui/components/ui/field";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";

interface EmptyCleanupDialogProps {
  /** Details returned by the latest check. */
  report: EmptyCardReport;
  /** Removes the current item. */
  remove: (ticket: string, keepNotes: boolean) => void;
}

export function EmptyCleanupDialog({ report, remove }: EmptyCleanupDialogProps) {
  const [open, setOpen] = useState(false);
  const [keepNotes, setKeepNotes] = useState(true);
  const endangered = report.rows.filter((row) => row.allEmpty).length;
  const total = report.rows.reduce((sum, row) => sum + row.cards.length, 0);
  const cards = total - (keepNotes ? endangered : 0);
  const notes = keepNotes ? 0 : endangered;
  const targets = countLabel(cards, "card") + (notes ? " and " + countLabel(notes, "note") : "");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setKeepNotes(true);
      }}
    >
      <DialogTrigger render={<Button variant="outline" disabled={!report.ticket} />}>
        Manage all empty cards…
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="grid gap-4">
        <DialogHeader>
          <DialogTitle>Clean up empty cards</DialogTitle>
          <DialogDescription>
            {countLabel(total, "empty card")} across {countLabel(report.rows.length, "note")}
          </DialogDescription>
        </DialogHeader>
        {endangered > 0 && (
          <Field orientation="horizontal">
            <Checkbox
              id="cleanup-keep-notes"
              aria-describedby="cleanup-preservation"
              checked={keepNotes}
              onCheckedChange={setKeepNotes}
            />
            <FieldContent>
              <FieldLabel htmlFor="cleanup-keep-notes">Keep notes with only empty cards</FieldLabel>
              <FieldDescription id="cleanup-preservation">
                Keep one card per note so its fields stay available for editing.
              </FieldDescription>
            </FieldContent>
          </Field>
        )}
        <p className="text-control" aria-live="polite">
          {cards === 0
            ? "Keeping these notes leaves no cards to delete."
            : notes
              ? `Deleting ${countLabel(cards, "card")} will also delete ${countLabel(notes, "note")}.`
              : `${countLabel(cards, "empty card")} will be deleted. All notes will be kept.`}
        </p>
        <DialogFooter>
          <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
          <Button
            variant="destructive"
            disabled={!cards || !report.ticket}
            onClick={() => {
              if (!report.ticket) return;
              setOpen(false);
              remove(report.ticket, keepNotes);
            }}
          >
            {cards ? `Delete ${targets}` : "Delete empty cards"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
