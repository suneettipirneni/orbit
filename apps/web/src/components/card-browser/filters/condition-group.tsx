import { FieldSet, FieldLegend } from "@orbit/ui/components/ui/field";
import { Button } from "@orbit/ui/button";
import { SelectField } from "@orbit/ui/components/select-field";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { RuleValue } from "./rule-value";
import { Plus, ListTree, Trash2 } from "lucide-react";
import { fields, changeFields, rule, group, type Group, type Rule, type Field } from "./expression";
interface ConditionProps {
  /** Whether to include historical changes. */
  history: boolean;
  /** Current value presented by the control. */
  value: Rule;
  /** Reports the edited value to the owner. */
  change: (rule: Rule) => void;
}

export function Condition({ value, change, history }: ConditionProps) {
  const { field } = value;
  return (
    <>
      <SelectField
        aria-label="Column"
        value={field}
        onValueChange={(selectionValue) =>
          change({ ...rule(selectionValue as Field), id: value.id })
        }
        items={Object.entries(history ? { ...changeFields, ...fields } : fields).map(
          ([k, label]) => ({ label: label, value: k }),
        )}
      />
      <RuleValue value={value} change={change} />
    </>
  );
}
interface ConditionGroupProps {
  /** Whether to include historical changes. */
  history?: boolean;
  /** Current value presented by the control. */
  value: Group;
  /** Reports the edited value to the owner. */
  change: (g: Group) => void;
  /** Removes the current item. */
  remove?: () => void;
}

export function ConditionGroup({ value, change, remove, history = false }: ConditionGroupProps) {
  const newRule = () => rule(history ? "change" : "state");
  function update(index: number, next: Rule | Group) {
    change({ ...value, items: value.items.map((item, i) => (i === index ? next : item)) });
  }
  function drop(index: number) {
    change({ ...value, items: value.items.filter((_, i) => i !== index) });
  }
  return (
    <FieldSet className="filter-group gap-1.5">
      <FieldLegend className="sr-only">Condition group</FieldLegend>
      <div className="filter-group-heading">
        <FieldLabel>
          Match{" "}
          <SelectField
            aria-label="Match conditions"
            value={value.join}
            onValueChange={(selectionValue) =>
              change({ ...value, join: selectionValue as Group["join"] })
            }
            items={[
              { label: "all", value: "all" },
              { label: "any", value: "any" },
            ]}
          />{" "}
          conditions
        </FieldLabel>
        {remove && (
          <Button
            variant="ghost"
            size="icon-xs"
            type="button"
            aria-label="Remove group"
            onClick={remove}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {!remove && value.items.length > 0 && (
        <div className="filter-rule filter-column-labels" aria-hidden="true">
          <span />
          <small>Column</small>
          <small>Operator</small>
          <small>Value</small>
        </div>
      )}
      {value.items.map((item, i) => (
        <div
          key={item.id}
          className={
            item.type === "rule"
              ? "filter-rule *:data-[slot=select-trigger]:w-full"
              : "nested-group"
          }
        >
          {item.type === "group" ? (
            <ConditionGroup
              history={history}
              value={item}
              change={(g) => update(i, g)}
              remove={() => drop(i)}
            />
          ) : (
            <>
              <span>{i === 0 ? "Where" : value.join === "all" ? "AND" : "OR"}</span>
              <Condition history={history} value={item} change={(r) => update(i, r)} />
              <Button
                variant="ghost"
                type="button"
                size="icon-xs"
                aria-label="Remove condition"
                onClick={() => drop(i)}
              >
                <Trash2 />
              </Button>
            </>
          )}
        </div>
      ))}
      <div className="filter-links">
        <Button
          variant="ghost"
          type="button"
          size="xs"
          onClick={() => change({ ...value, items: [...value.items, newRule()] })}
        >
          <Plus />
          Condition
        </Button>
        <Button
          variant="ghost"
          type="button"
          size="xs"
          onClick={() => change({ ...value, items: [...value.items, group([newRule()])] })}
        >
          <ListTree />
          Condition group
        </Button>
      </div>
    </FieldSet>
  );
}
