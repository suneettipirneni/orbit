import { cardScopes, type CardScope } from "@orbit/contracts";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { Star } from "lucide-react";
import { StateFilter } from "./state-filter";
import type { BrowserMode } from "./use-card-search";

interface Props {
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
  /** Restricts which records the operation can affect. */
  scope: CardScope;
  /** Reports the edited value to the owner. */
  change: (scope: CardScope) => void;
}

export function BrowserViews({ mode, scope, change }: Props) {
  return (
    <div className="browser-view-bar">
      <div className="expanded-browser-views">
        <ViewSwitch
          label="Browser views"
          className="scope-views"
          value={scope}
          onChange={change}
          options={cardScopes.map((value) => ({
            value,
            name: "Show " + value + " " + mode,
            label: (
              <>
                {value === "marked" && <Star aria-hidden="true" className="size-3" />}
                <span className="capitalize">{value}</span>
              </>
            ),
          }))}
        />
      </div>
      <div className="compact-browser-view">
        <StateFilter size="default" label="Browser view" value={scope} change={change} />
      </div>
    </div>
  );
}
