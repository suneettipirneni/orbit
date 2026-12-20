import { Checkbox } from "@orbit/ui/components/ui/checkbox";
interface Props {
  /** Human-readable text identifying this control. */
  label: string;
  /** Number of items represented by this entry. */
  count: number;
  /** Total number of matching items. */
  total: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Updates membership in the checked selection. */
  check: (checked: boolean) => void;
}
export function PageCheckbox({ label, count, total, disabled, check }: Props) {
  return (
    <Checkbox
      aria-label={label}
      disabled={disabled}
      checked={total > 0 && count === total}
      indeterminate={count > 0 && count < total}
      onCheckedChange={(checked) => check(checked)}
    />
  );
}
