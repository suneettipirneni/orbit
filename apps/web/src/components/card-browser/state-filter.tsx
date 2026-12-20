import { SelectField } from "@orbit/ui/components/select-field";
import { ListFilter } from "lucide-react";
import { cardScopes, type CardScope } from "@orbit/contracts";
const labels = {
  all: "All",
  marked: "Marked",
  due: "Due",
  new: "New",
  suspended: "Suspended",
  buried: "Buried",
};
interface StateFilterProps {
  /** Current value presented by the control. */
  value: CardScope;
  /** Reports the edited value to the owner. */
  change: (scope: CardScope) => void;
  /** Human-readable text identifying this control. */
  label?: string;
  /** Identifier for this state filter. */
  id?: string;
  /** Size variant for the control. */
  size?: "sm" | "default";
}

export function StateFilter({
  value,
  change,
  id,
  size = "sm",
  label = "Filter by card state",
}: StateFilterProps) {
  return (
    <SelectField
      size={size}
      leading={<ListFilter aria-hidden="true" />}
      data-filtered={value !== "all"}
      id={id}
      aria-label={label}
      value={value}
      onValueChange={(selectionValue) => change(selectionValue as CardScope)}
      items={cardScopes.map((scope) => ({ label: labels[scope], value: scope }))}
    />
  );
}
