import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import type { ScheduleScope } from "@orbit/contracts";
import { request } from "../../../lib/api";
import type { CardBatch } from "../use-card-batch";
import { ScheduleForm } from "./schedule-form";
import { useScheduleDraft } from "./use-schedule-draft";
const load = (ids?: Set<number>, signal?: AbortSignal) =>
  ids?.size ? request("scheduleScope", { cardIds: [...ids] }, signal) : Promise.resolve(undefined);
const trigger = () =>
  document.getElementById("batch-more-actions") ?? document.getElementById("card-search");
interface Props {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Version used to detect changes to the schedule panel. */
  revision: number;
}
export function SchedulePanel({ batch, wide, revision }: Props) {
  const { source } = useAsyncRead(load, batch.cardIds, revision);
  function close() {
    if (!batch.saving) {
      batch.dispatch({ type: "close" });
      trigger()?.focus();
    }
  }
  const common = {
    inline: wide,
    open: true,
    title: "Scheduling",
    description:
      (batch.cardIds?.size ?? 0).toLocaleString() +
      (batch.cardIds?.size === 1 ? " selected card" : " selected cards"),
    returnFocus: trigger,
    closeIcon: <X />,
    onOpenChange: (open: boolean) => {
      if (!open) close();
    },
  };
  const cancel = (
    <Button variant="outline" disabled={batch.saving} onClick={close}>
      Cancel
    </Button>
  );
  const failure = (error: string) => (
    <DetailDrawer {...common} actions={cancel}>
      <p role="alert">{error}</p>
    </DetailDrawer>
  );
  if (batch.cardError) return failure(batch.cardError);
  return (
    <Read
      source={source}
      fallback={
        <DetailDrawer {...common} actions={cancel}>
          <SkeletonRows aria-label="Loading schedules" rows={3} />
        </DetailDrawer>
      }
      failure={failure}
    >
      {(scope) =>
        scope ? (
          <LoadedPanel common={common} scope={scope} batch={batch} cancel={cancel} />
        ) : (
          failure("No cards selected.")
        )
      }
    </Read>
  );
}
interface LoadedPanelProps {
  /** Shared inputs for the detail drawer. */
  common: Omit<Parameters<typeof DetailDrawer>[0], "actions" | "children">;
  /** Restricts which records the operation can affect. */
  scope: ScheduleScope;
  /** Group of records to process together. */
  batch: CardBatch;
  /** Control for dismissing the current operation. */
  cancel: React.ReactNode;
}

export function LoadedPanel({ common, scope, batch, cancel }: LoadedPanelProps) {
  const draft = useScheduleDraft(scope, batch.scheduleAction);
  return (
    <DetailDrawer
      {...common}
      actions={
        <>
          {cancel}
          <Button type="submit" form="schedule-cards" disabled={!draft.change || batch.saving}>
            {batch.saving ? "Applying…" : draft.label}
          </Button>
        </>
      }
    >
      <dl className="schedule-states">
        {["New", "Learning", "Review", "Relearning"].map((name, i) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{scope.states[i].toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <ScheduleForm
        scope={scope}
        draft={draft}
        disabled={batch.saving}
        save={() => {
          if (draft.change && !batch.saving) void batch.schedule(scope.ticket, draft.change);
        }}
      />
      {batch.error && (
        <Alert variant="destructive">
          <AlertDescription>{batch.error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
