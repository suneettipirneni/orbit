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
export function StateFilter({
  value,
  change,
  id,
  size = "sm",
  label = "Filter by card state",
}: {
  value: CardScope;
  change: (scope: CardScope) => void;
  label?: string;
  id?: string;
  size?: "sm" | "default";
}) {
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
