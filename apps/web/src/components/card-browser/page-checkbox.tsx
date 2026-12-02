import { Checkbox } from "@orbit/ui/components/ui/checkbox";
interface Props {
  label: string;
  count: number;
  total: number;
  disabled: boolean;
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
