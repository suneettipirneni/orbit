import type { ReactNode } from "react";
import { Button } from "@orbit/ui/button";
import type { BrowserResults } from "./use-card-search";
export function ResultPaging({
  result,
  navigation,
  loading,
  error,
  retry,
}: {
  result: BrowserResults;
  navigation?: ReactNode;
  loading: boolean;
  error?: string;
  retry: () => void;
}) {
  return (
    <div
      className="browser-paging flex items-center justify-between gap-2"
      aria-label="Result status"
    >
      <span className="text-caption text-muted-foreground" role="status">
        {loading ? "Loading more…" : `${result.total.toLocaleString()} results`}
      </span>
      {error && (
        <span role="alert" className="text-caption text-destructive">
          {error}{" "}
          <Button size="xs" variant="ghost" onClick={retry}>
            Retry
          </Button>
        </span>
      )}
      {navigation}
    </div>
  );
}
