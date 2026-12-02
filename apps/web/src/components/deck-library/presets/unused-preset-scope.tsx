import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";

export function UnusedPresetScope({
  preserveAssignment,
  disabled,
  change,
}: {
  preserveAssignment: boolean;
  disabled: boolean;
  change: (preserve: boolean) => void;
}) {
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
