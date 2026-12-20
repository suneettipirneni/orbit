import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Suspense, use } from "react";
import { Rows3, Rows2 } from "lucide-react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import type { ReactNode } from "react";
import { Button } from "@orbit/ui/button";
import type { BrowserResults } from "./use-card-search";
interface ResultPagingProps {
  /** Result returned for the current result paging. */
  result: BrowserResults;
  /** Controls for moving between results. */
  navigation?: ReactNode;
  /** Current presentation of the data. */
  view?: { reading: boolean; change: (value: boolean) => void };
  /** File suffix identifying the selected format. */
  extension?: Promise<void>;
  /** Failure to report for the current operation. */
  error?: string;
  /** Repeats the failed operation. */
  retry: () => void;
}

export function ResultPaging({
  result,
  navigation,
  view,
  extension,
  error,
  retry,
}: ResultPagingProps) {
  return (
    <div
      className="browser-paging flex items-center justify-between gap-2"
      aria-label="Result status"
    >
      <span className="text-caption text-muted-foreground" role="status">
        <Suspense
          fallback={<Skeleton role="status" aria-label="Loading more" className="h-3 w-16" />}
        >
          <ResultCount result={result} extension={extension} />
        </Suspense>
      </span>
      {error && (
        <span role="alert" className="text-caption text-destructive">
          {error}{" "}
          <Button size="xs" variant="ghost" action={retry}>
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

interface ResultCountProps {
  /** Result returned for the current result count. */
  result: BrowserResults;
  /** File suffix identifying the selected format. */
  extension?: Promise<void>;
}

export function ResultCount({ result, extension }: ResultCountProps) {
  if (extension) use(extension);
  return result.total.toLocaleString() + " results";
}
