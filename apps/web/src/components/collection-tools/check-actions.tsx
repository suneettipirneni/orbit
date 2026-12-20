import { CollectionIntro } from "../workspace/collection-intro";
import { Button } from "@orbit/ui/button";
import { countLabel } from "./count-label";
import type { CheckTab } from "./use-collection-checks";

const checks = {
  "Media files": ["Check media", "Find missing attachments and unused media files."],
  "Empty cards": [
    "Find empty cards",
    "Review cards with a blank front before choosing which ones to delete.",
  ],
  Database: [
    "Check and repair…",
    "Orbit backs up your collection before repairing errors and rebuilding caches.",
  ],
} satisfies Record<Exclude<CheckTab, "Duplicates">, [string, string]>;

interface CheckActionsProps {
  /** Currently selected tab. */
  tab: Exclude<CheckTab, "Duplicates">;
  /** Starts work through the shared action controller. */
  run: (tab: CheckTab) => void;
  /** Number of items checked. */
  checked?: number;
  /** Number of items represented by this entry. */
  count?: number;
  /** Render in the surrounding flow. */
  inline?: boolean;
  /** Whether the current action is waiting for completion. */
  pending?: boolean;
}

export function CheckActions({
  tab,
  run,
  checked,
  count,
  inline = false,
  pending = false,
}: CheckActionsProps) {
  const [action, description] = checks[tab];
  if (!inline && !pending && checked === undefined) {
    return (
      <section aria-label={tab + " check"}>
        <CollectionIntro art="check" title={tab} description={description}>
          <Button variant="outline" onClick={() => run(tab)}>
            {action}
          </Button>
        </CollectionIntro>
      </section>
    );
  }
  return (
    <section
      aria-label={tab + " check"}
      className={inline ? "contents" : "flex flex-wrap items-center justify-between gap-3"}
    >
      <div className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-object">{tab}</h2>
        {count !== undefined && (
          <span className="text-caption text-muted-foreground">{countLabel(count, "result")}</span>
        )}
        {checked !== undefined ? (
          <p className="text-caption text-muted-foreground">
            Last checked{" "}
            <time dateTime={new Date(checked).toISOString()}>
              {new Date(checked).toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
              })}
            </time>
          </p>
        ) : (
          <p className="basis-full text-control text-muted-foreground">{description}</p>
        )}
      </div>
      <Button className={inline ? "order-3" : undefined} variant="outline" onClick={() => run(tab)}>
        {action}
      </Button>
    </section>
  );
}
