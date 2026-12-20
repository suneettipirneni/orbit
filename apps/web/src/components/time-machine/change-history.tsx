import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { useAsyncRead } from "@orbit/react-hooks";
import { Button } from "@orbit/ui/button";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import {
  historyPageSize,
  type ChangeHistory,
  type Comparison,
  type TimeRow,
} from "@orbit/contracts";
import { request } from "../../lib/api";
import { clock, when } from "./timeline";
import { describe, EventValues } from "./change-values";

function readSteps(input: ChangeHistory, signal: AbortSignal) {
  return request("changeHistory", input, signal);
}

interface ChangeTimelineProps {
  /** Current record in the table. */
  row: TimeRow;
  /** Range and scope of the snapshots being compared. */
  comparison: Comparison;
  /** Whether the range covers one study day. */
  singleDay: boolean;
}

function useVisibleTimeline(data: Awaited<ReturnType<typeof readSteps>> | undefined) {
  const timeline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Reveal the first steps even when the disclosure was at the bottom of the grid.
    const panel = timeline.current?.closest(".tm-inspector");
    const viewport = panel?.closest('[data-slot="table-container"]');
    const header = viewport?.querySelector("thead");
    const entry = panel?.closest("tr")?.previousElementSibling;
    if (!viewport || !panel || !entry || !header || !data) return;
    const room = entry.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
    const overflow = panel.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom;
    if (room > 0 && overflow > 0) viewport.scrollTop += Math.min(room, overflow);
  }, [data]);

  return timeline;
}

export function ChangeTimeline({ row, comparison, singleDay }: ChangeTimelineProps) {
  const [whole, setWhole] = useState(false);
  const [page, setPage] = useState(0);
  const { from, to, setId, collectionId } = comparison;
  const input = {
    from,
    to,
    setId,
    collectionId,
    page,
    ref: row.ref,
    field: whole ? undefined : row.field,
  };
  const shown = whole || row.steps > 1;
  const { data, error } = useAsyncRead(readSteps, input, undefined, { enabled: shown });
  const count = whole ? row.cardSteps : row.steps;
  const start = page * historyPageSize;
  const end = Math.min(start + historyPageSize, count);
  function changeScope(all: boolean) {
    setWhole(all);
    setPage(0);
  }
  const timeline = useVisibleTimeline(data);
  if (!shown)
    return (
      <Button variant="link" size="sm" className="mt-1" onClick={() => changeScope(true)}>
        <History /> Show card history · {row.cardSteps.toLocaleString()}
      </Button>
    );
  return (
    <div className="tm-history" ref={timeline}>
      <div className="tm-history-tools">
        {row.steps === 1 ? (
          <Button variant="link" size="sm" onClick={() => changeScope(false)}>
            <History /> Hide card history
          </Button>
        ) : row.cardSteps > row.steps ? (
          <ViewSwitch
            label="Timeline scope"
            value={whole}
            onChange={changeScope}
            options={[
              { value: false, label: "This change" },
              { value: true, label: "Whole card · " + row.cardSteps.toLocaleString() },
            ]}
          />
        ) : (
          <span className="font-medium">Change history</span>
        )}
        {count > historyPageSize && (
          <div className="tm-history-pages">
            <span role="status">
              {(start + 1).toLocaleString()}–{end.toLocaleString()} of {count.toLocaleString()}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={!page}
              aria-label="Earlier steps"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={end >= count}
              aria-label="Later steps"
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading history…</p>
      ) : data.length !== end - start ? (
        <p role="status">History changed. Refresh Time Machine.</p>
      ) : (
        <ol aria-label="Change history" start={start + 1}>
          {data.map((event, i) => (
            <li key={start + i} data-current={start + i + 1 === count || undefined}>
              <time dateTime={new Date(event.time).toISOString()} title={when(event.time)}>
                {singleDay ? clock.format(event.time) : when(event.time)}
              </time>
              <span className="tm-history-origin">{event.origin}</span>
              <div className="tm-history-event">
                {whole && <span className="tm-history-field">{describe(event)}</span>}
                <EventValues row={event} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
