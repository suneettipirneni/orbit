import { ChevronDown, ChevronUp, ChevronsDown, ChevronsUp } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import type { BrowserResults } from "./use-card-search";

export const destinations = [
  ["first", "First result", ChevronsUp],
  ["previous", "Previous result", ChevronUp],
  ["next", "Next result", ChevronDown],
  ["last", "Last result", ChevronsDown],
] as const;
export type Destination = (typeof destinations)[number][0];

export function resultNavigation(result: BrowserResults, selected?: number) {
  const index = result.rows.findIndex((r) => r.id === selected);
  const start = result.page * result.pageSize;
  const position = index < 0 ? undefined : start + index;
  function target(destination: Destination) {
    if (destination === "first") return 0;
    if (destination === "last") return result.total - 1;
    if (position === undefined) return destination === "next" ? start : start - 1;
    return position + (destination === "next" ? 1 : -1);
  }
  return { position, target, total: result.total };
}

export function ResultNavigation({
  navigation,
  go,
  disabled,
  showPosition,
}: {
  navigation: ReturnType<typeof resultNavigation>;
  go: (destination: Destination) => void;
  disabled: boolean;
  showPosition: boolean;
}) {
  return (
    <div
      className="flex items-center justify-between gap-2"
      role="group"
      aria-label="Navigate results"
    >
      {showPosition && navigation.position !== undefined && (
        <span className="text-caption tabular-nums text-muted-foreground">
          Result {(navigation.position + 1).toLocaleString()} of {navigation.total.toLocaleString()}
        </span>
      )}
      <ButtonGroup aria-label="Result navigation">
        {destinations.map(([key, label, Icon]) => {
          const target = navigation.target(key);
          const unavailable =
            disabled ||
            target < 0 ||
            target >= navigation.total ||
            (showPosition && navigation.position === target);
          return (
            <Button
              key={key}
              type="button"
              variant="outline"
              size="icon-sm"
              data-workspace-events={unavailable ? undefined : "browser-go-" + key}
              aria-label={label}
              title={label}
              disabled={unavailable}
              onClick={() => go(key)}
            >
              <Icon />
            </Button>
          );
        })}
      </ButtonGroup>
    </div>
  );
}
