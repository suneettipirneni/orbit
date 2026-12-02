import { Fragment } from "react";
import { Button } from "@orbit/ui/button";
import { X } from "lucide-react";
import { fields, operators, countRules, type Group, type Rule } from "./expression";
import type { BrowserFilters } from "./use-browser-filters";

function labelFor(item: Rule | Group) {
  if (item.type === "group")
    return (item.join === "any" ? "Any" : "All") + " of " + countRules(item) + " conditions";
  const operator = operators(item.field)
    .find(([value]) => value === item.op)?.[1]
    .toLowerCase();
  const rating = item.rating
    ? " · " + ["", "Again", "Hard", "Good", "Easy"][Number(item.rating)]
    : "";
  return [fields[item.field], operator, item.value + rating].filter(Boolean).join(" ");
}

export function AppliedFilters({
  filters,
  disabled,
}: {
  filters: BrowserFilters;
  disabled: boolean;
}) {
  const tree = filters.current?.tree;
  if (!tree?.items.length) return null;
  return (
    <div className="applied-filters" role="group" aria-label="Applied conditions">
      {tree.items.map((item, index) => {
        const label = labelFor(item);
        return (
          <Fragment key={item.id}>
            {index > 0 && tree.join === "any" && (
              <span className="text-caption text-muted-foreground">or</span>
            )}
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={disabled}
              className="min-w-0 max-w-full"
              title={"Remove " + label}
              aria-label={"Remove " + label}
              onClick={() => filters.remove(item.id)}
            >
              <span className="truncate">{label}</span>
              <X aria-hidden="true" className="size-3 text-muted-foreground" />
            </Button>
          </Fragment>
        );
      })}
    </div>
  );
}
