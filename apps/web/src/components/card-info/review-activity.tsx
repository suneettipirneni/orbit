import { Badge } from "@orbit/ui/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@orbit/ui/components/ui/card";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { useState } from "react";
import type { ReviewEvent } from "@orbit/contracts";
import { RetainedAnswers } from "./retained-answers";
import { ReviewHistory } from "./review-history";
import { ReviewMetrics } from "./review-metrics";
const periods = [
  ["All time", 0],
  ["1y", 365],
  ["180d", 180],
  ["90d", 90],
  ["30d", 30],
] as const;
interface ReviewActivityProps {
  /** Identifier of the card in the collection. */
  cardId: string;
  /** Recorded events in display order. */
  log: ReviewEvent[];
  /** Time at which the snapshot was captured. */
  asOf: number;
  /** Change counter supplied by the owning window. */
  externalRevision?: number;
}

export function ReviewActivity({ cardId, log, asOf, externalRevision }: ReviewActivityProps) {
  const [days, setDays] = useState(0);
  const entries = days ? log.filter((r) => r.timestamp >= asOf / 1000 - days * 86400) : log;
  return (
    <Card size="sm" className="review-activity gap-0 overflow-hidden rounded-control">
      <CardHeader className="flex flex-wrap items-center gap-2">
        <CardTitle role="heading" aria-level={2}>
          Review log
        </CardTitle>
        {log.length > 0 && (
          <>
            <Badge variant="outline">
              {entries.length} {entries.length === 1 ? "entry" : "entries"}
            </Badge>
            <ViewSwitch
              className="activity-period"
              label="Review period"
              value={days}
              options={periods.map(([label, value]) => ({ label, value }))}
              onChange={setDays}
            />
          </>
        )}
      </CardHeader>
      {/* Only accepted rows feed the period picker, metrics and history.
          A saved alternative may predate the selected period. */}
      <RetainedAnswers cardId={cardId} externalRevision={externalRevision} />
      {entries.length ? (
        <>
          <ReviewMetrics log={entries} />
          <ReviewHistory key={days} log={entries} />
        </>
      ) : (
        <p className="review-empty">
          {log.length ? "No reviews in this period." : "This card has no review history."}
        </p>
      )}
    </Card>
  );
}
