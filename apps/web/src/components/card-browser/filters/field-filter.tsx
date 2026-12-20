import { useId, useState } from "react";
import { ListFilter, Tag, Layers2, CircleDot } from "lucide-react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
} from "@orbit/ui/components/ui/popover";
import { Button } from "@orbit/ui/button";
import { fields, changeFields, rule, type Field, type Rule } from "./expression";
import { RuleValue } from "./rule-value";

interface FieldFilterProps {
  /** Field to display or modify. */
  field: Field;
  /** Column used to locate or order the value. */
  column?: string;
  /** Use condensed spacing when space is limited. */
  compact?: boolean;
  /** Commits the current choices. */
  apply: (item: Rule) => void;
}

export function FieldFilter({ field, column, compact = false, apply }: FieldFilterProps) {
  const triggerId = useId();
  const [draft, edit] = useState<Rule | null>(null);
  const label = column ? "Filter by " + column.toLowerCase() : "Add " + field + " filter";
  return (
    <Popover open={!!draft} onOpenChange={(open) => edit(open ? rule(field) : null)}>
      <PopoverTrigger
        id={triggerId}
        render={
          <Button
            variant="ghost"
            size={column ? "icon-xs" : compact ? "icon-sm" : "xs"}
            className={column ? "column-filter" : "quick-filter capitalize"}
          />
        }
        aria-label={label}
        title={label}
      >
        {column ? (
          <ListFilter />
        ) : (
          <>
            {field === "deck" ? <Layers2 /> : field === "tag" ? <Tag /> : <CircleDot />}
            {!compact && <span>{field}</span>}
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        aria-labelledby={triggerId}
        align="start"
        className="max-h-(--available-height) w-60 max-w-[calc(100vw-1rem)] overflow-y-auto"
      >
        <PopoverHeader>
          <PopoverTitle>{{ ...fields, ...changeFields }[field]}</PopoverTitle>
        </PopoverHeader>
        {draft && (
          <form
            className="field-filter-form"
            onSubmit={(e) => {
              e.preventDefault();
              apply(draft);
              edit(null);
            }}
          >
            <RuleValue inline value={draft} change={edit} />
            <Button type="submit">Apply filter</Button>
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}
