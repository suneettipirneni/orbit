import { Rows3, Rows2 } from "lucide-react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import type { ReactNode } from "react";
import { Button } from "@orbit/ui/button";
import type { BrowserResults } from "./use-card-search";
export function ResultPaging({
  result,
  navigation,
  view,
  loading,
  error,
  retry,
}: {
  result: BrowserResults;
  navigation?: ReactNode;
  view?: { reading: boolean; change: (value: boolean) => void };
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
      {view && (
        <ViewSwitch
          className="grid-density"
          label="Card display"
          value={view.reading}
          options={[
            {
              value: false,
              name: "Compact rows",
              label: (
                <>
                  <Rows3 className="size-3.5" />
                  <span>Compact</span>
                </>
              ),
            },
            {
              value: true,
              name: "Reading rows",
              label: (
                <>
                  <Rows2 className="size-3.5" />
                  <span>Reading</span>
                </>
              ),
            },
          ]}
          onChange={view.change}
        />
      )}
      {navigation}
    </div>
  );
}
