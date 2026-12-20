import { InputGroup, InputGroupInput, InputGroupAddon } from "@orbit/ui/components/ui/input-group";
import { SelectField } from "@orbit/ui/components/select-field";
import type { Rule } from "./expression";

interface RatingValueProps {
  /** Current value presented by the control. */
  value: Rule;
  /** Reports the edited value to the owner. */
  change: (next: Rule) => void;
}

export function RatingValue({ value, change }: RatingValueProps) {
  const exact = value.op === "on";
  return (
    <div className="rating-filter-value">
      <InputGroup>
        <InputGroupInput
          className="w-0 min-w-0"
          type="number"
          aria-label={exact ? "Study days ago" : "Number of study days"}
          min={exact ? 0 : 1}
          required
          step={1}
          value={value.value}
          onChange={(event) => change({ ...value, value: event.target.value })}
        />
        <InputGroupAddon className="shrink-0 whitespace-nowrap" align="inline-end">
          {exact ? "days ago" : "days"}
        </InputGroupAddon>
      </InputGroup>
      <SelectField
        aria-label="Answer rating"
        value={value.rating ?? ""}
        onValueChange={(selectionValue) => change({ ...value, rating: selectionValue })}
        items={[
          { label: "Any rating", value: "" },
          ...(["Again", "Hard", "Good", "Easy"].map((name, index) => ({
            label: "Rated " + name,
            value: index + 1,
          })) ?? []),
        ]}
      />
    </div>
  );
}
