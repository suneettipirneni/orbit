import { useState } from "react";
import { describeRetainedAnswers, useConflicts } from "@orbit/study-sync/react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { Comparisons } from "../sync/conflict-dialog";

// The short notice always describes the newest alternative. The dialog
// owns a separate pager so browsing older answers cannot silently change
// the summary. Both read the same local journal, even without a network.
interface RetainedAnswersProps {
  /** Identifier of the card in the collection. */
  cardId: string;
  /** Change counter supplied by the owning window. */
  externalRevision?: number;
}

export function RetainedAnswers({ cardId, externalRevision }: RetainedAnswersProps) {
  const [open, setOpen] = useState(false);
  const { data, error, refresh } = useConflicts(cardId, externalRevision);
  const summary = describeRetainedAnswers(data);
  if (error && !open)
    return (
      <div className="mx-4 my-2 text-sm" role="alert">
        Couldn’t check saved answers.{" "}
        <Button variant="outline" size="sm" onClick={refresh}>
          Retry
        </Button>
      </div>
    );
  if (!summary && !open) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {summary && (
        <div className="mx-4 my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
          <div role="status" className="min-w-0">
            <p>Saved separately · Excluded from review totals</p>
            <p className="text-muted-foreground">{summary}</p>
          </div>
          <DialogTrigger render={<Button variant="outline" size="sm" />}>
            Compare answers
          </DialogTrigger>
        </div>
      )}
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Compare answers</DialogTitle>
          <DialogDescription>
            Review the answers saved for this card. Your choice will sync across devices.
          </DialogDescription>
        </DialogHeader>
        <Comparisons cardId={cardId} externalRevision={externalRevision} />
      </DialogContent>
    </Dialog>
  );
}
