import { Badge } from "@orbit/ui/components/ui/badge";
import {
  Dialog,
  DialogTitle,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogClose,
} from "@orbit/ui/components/ui/dialog";
import { useState } from "react";
import { ListFilter, X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { CardScope } from "@orbit/contracts";
import { ConditionGroup } from "./condition-group";
import { countRules } from "./expression";
import type { BrowserFilters, Filters } from "./use-browser-filters";
interface Props {
  /** Conditions applied to the visible results. */
  filters: BrowserFilters;
  /** Restricts which records the operation can affect. */
  scope: CardScope;
  /** Whether to include historical changes. */
  history?: boolean;
}
export function FilterBuilder({ filters, scope, history }: Props) {
  const count = (filters.current ? countRules(filters.current.tree) : 0) + Number(scope !== "all");
  const [draft, setDraft] = useState<Filters>();
  return (
    <Dialog
      open={!!draft}
      disablePointerDismissal
      onOpenChange={(next) => {
        if (next) setDraft(filters.draftForBuilder());
        else setDraft(undefined);
      }}
    >
      <DialogTrigger
        render={
          <Button size={history ? "sm" : "default"} variant={count ? "secondary" : "outline"} />
        }
        aria-label={count ? `Filters (${count})` : "Filters"}
        title="Filters"
      >
        <ListFilter />
        <span className="filter-trigger-label">Filters</span>
        {count > 0 && <Badge variant="outline">{count}</Badge>}
      </DialogTrigger>
      {draft && (
        <DialogContent
          showCloseButton={false}
          className="filter-dialog max-h-[90dvh] overflow-auto sm:max-w-[40rem]"
          aria-labelledby="filters-title"
        >
          <form
            className="grid min-w-0 gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              filters.submit(draft);
              setDraft(undefined);
            }}
          >
            <DialogHeader>
              <DialogTitle id="filters-title">Filters</DialogTitle>
              <DialogClose
                aria-label="Close filters"
                render={
                  <Button variant="ghost" size="icon-sm" className="absolute right-2 top-2" />
                }
              >
                <X />
              </DialogClose>
            </DialogHeader>
            <div className="filter-body">
              {draft.base && (
                <div className="filter-base">
                  Search within <code>{draft.base}</code>
                </div>
              )}
              {history && (
                <p className="mb-3 text-control text-muted-foreground">
                  Before and After use recorded values. Card filters use the current collection.
                </p>
              )}
              <ConditionGroup
                history={history}
                value={draft.tree}
                change={(tree) => setDraft({ ...draft, tree })}
              />
            </div>
            <DialogFooter>
              <Button
                variant="ghost"
                type="button"
                className="sm:mr-auto"
                onClick={() => setDraft({ ...draft, tree: { ...draft.tree, items: [] } })}
              >
                Clear filters
              </Button>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Apply filters</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
