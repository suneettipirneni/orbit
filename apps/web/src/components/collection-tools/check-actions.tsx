import { Button } from "@orbit/ui/button";
import { countLabel } from "./count-label";
import type { CheckTab } from "./use-collection-checks";

const checks = {
  "Media files": ["Check media", "Find missing attachments and unused files."],
  "Empty cards": ["Find empty cards", "Find cards their notes would no longer generate."],
  Database: ["Check and repair…", "Back up the collection and repair database inconsistencies."],
} satisfies Record<Exclude<CheckTab, "Duplicates">, [string, string]>;

export function CheckActions({
  tab,
  run,
  checked,
  count,
  inline = false,
}: {
  tab: Exclude<CheckTab, "Duplicates">;
  run: (tab: CheckTab) => void;
  checked?: number;
  count?: number;
  inline?: boolean;
}) {
  const [action, description] = checks[tab];
  return (
    <section
      aria-label={tab + " check"}
      className={inline ? "contents" : "flex flex-wrap items-center justify-between gap-3"}
    >
      <div className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold">{tab}</h2>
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
          <p className="text-control text-muted-foreground">{description}</p>
        )}
      </div>
      <Button className={inline ? "order-3" : undefined} variant="outline" onClick={() => run(tab)}>
        {action}
      </Button>
    </section>
  );
}
