import { RatingValue } from "./rating-value";
import { SelectField } from "@orbit/ui/components/select-field";
import { Input } from "@orbit/ui/components/ui/input";
import { CollectionFilterValue } from "./collection-filter-value";
import { operators, choices, dayWindow, numeric, type Rule } from "./expression";
interface RuleValueProps {
  /** Current value presented by the control. */
  value: Rule;
  /** Reports the edited value to the owner. */
  change: (rule: Rule) => void;
  /** Render in the surrounding flow. */
  inline?: boolean;
}

export function RuleValue({ value, change, inline = false }: RuleValueProps) {
  const { field } = value;
  return (
    <>
      <SelectField
        aria-label="Operator"
        value={value.op}
        onValueChange={(selectionValue) => change({ ...value, op: selectionValue })}
        items={operators(field).map(([k, label]) => ({ label: label, value: k }))}
      />
      {field === "rated" ? (
        <RatingValue value={value} change={change} />
      ) : choices[field] ? (
        <SelectField
          aria-label="Value"
          value={value.value}
          onValueChange={(selectionValue) => change({ ...value, value: selectionValue })}
          items={
            choices[field]?.map((v) => ({
              label:
                field === "flag" && v === "0"
                  ? "Unflagged"
                  : v === "learn"
                    ? "Learning"
                    : v.charAt(0).toUpperCase() + v.slice(1),
              value: v,
            })) ?? []
          }
        />
      ) : field === "deck" || field === "tag" || field === "note" || field === "card" ? (
        <CollectionFilterValue
          inline={inline}
          field={field}
          value={value.value}
          change={(next) => change({ ...value, value: next })}
        />
      ) : (
        <Input
          aria-label="Value"
          type={numeric(field) ? "number" : "text"}
          min={dayWindow(field) ? 1 : 0}
          step={1}
          required
          pattern={numeric(field) ? undefined : ".*\\S.*"}
          placeholder={numeric(field) ? "0" : "Enter value"}
          value={value.value}
          onChange={(e) => change({ ...value, value: e.target.value })}
        />
      )}
    </>
  );
}
