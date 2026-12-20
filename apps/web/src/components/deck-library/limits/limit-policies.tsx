import type { LimitPolicies as Policies } from "@orbit/contracts";
import {
  Field,
  FieldContent,
  FieldLabel,
  FieldDescription,
  FieldSet,
  FieldLegend,
} from "@orbit/ui/components/ui/field";
import { Switch } from "@orbit/ui/components/ui/switch";
const rules = [
  {
    key: "newCardsIgnoreReviewLimit",
    label: "New cards ignore review limit",
    description: "Allow new cards even after reaching the review limit.",
  },
  {
    key: "applyAllParentLimits",
    label: "Limits start from top",
    description: "Apply parent-deck limits when studying a subdeck on its own.",
  },
] as const;
interface LimitPoliciesProps {
  /** Current value presented by the control. */
  value: Policies;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (value: Policies) => void;
}

export function LimitPolicies({ value, disabled, change }: LimitPoliciesProps) {
  return (
    <FieldSet disabled={disabled} className="mt-5 gap-3">
      <FieldLegend variant="label">Collection rules</FieldLegend>
      <FieldDescription>These settings apply to every deck.</FieldDescription>
      {rules.map((rule) => (
        <Field orientation="horizontal" key={rule.key}>
          <FieldContent>
            <FieldLabel htmlFor={`limit-policy-${rule.key}`}>{rule.label}</FieldLabel>
            <FieldDescription id={`limit-help-${rule.key}`}>{rule.description}</FieldDescription>
          </FieldContent>
          <Switch
            id={`limit-policy-${rule.key}`}
            aria-describedby={`limit-help-${rule.key}`}
            checked={value[rule.key]}
            onCheckedChange={(checked) => change({ ...value, [rule.key]: checked })}
          />
        </Field>
      ))}
    </FieldSet>
  );
}
