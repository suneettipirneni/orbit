import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@orbit/ui/components/ui/input-group";
import type { Mask } from "./masks";

interface MaskRotationProps {
  /** Occlusion shape currently being edited. */
  mask: Mask;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (angle: number) => void;
}

export function MaskRotation({ mask, disabled, change }: MaskRotationProps) {
  const degrees = Number((mask.angle ?? 0).toFixed(3));
  return (
    <Field orientation="horizontal" className="w-fit">
      <FieldLabel htmlFor="mask-rotation">Rotation</FieldLabel>
      <InputGroup className="w-24">
        <InputGroupInput
          key={`${mask.start}:${degrees}`}
          id="mask-rotation"
          type="number"
          step="any"
          defaultValue={degrees}
          disabled={disabled}
          onBlur={(event) => {
            const angle = event.currentTarget.valueAsNumber;
            if (Number.isFinite(angle)) change(angle % 360);
            else event.currentTarget.value = String(degrees);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>°</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}
