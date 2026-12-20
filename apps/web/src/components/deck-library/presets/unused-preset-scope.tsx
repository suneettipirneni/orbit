import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";

interface UnusedPresetScopeProps {
  /** Keep the existing deck-to-preset assignment. */
  preserveAssignment: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (preserve: boolean) => void;
}

export function UnusedPresetScope({
  preserveAssignment,
  disabled,
  change,
}: UnusedPresetScopeProps) {
  return (
    <ToggleGroup
      aria-label="Preset action"
      value={[preserveAssignment ? "edit" : "assign"]}
      disabled={disabled}
      onValueChange={(value) => {
        if (value.length) change(value[0] === "edit");
      }}
    >
      <ToggleGroupItem value="assign">Use for this deck</ToggleGroupItem>
      <ToggleGroupItem value="edit">Edit preset only</ToggleGroupItem>
    </ToggleGroup>
  );
}
