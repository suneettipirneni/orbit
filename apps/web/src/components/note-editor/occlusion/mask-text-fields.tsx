import { useMaskTextDraft } from "./use-mask-text-draft";
import { Field, FieldError, FieldGroup, FieldLabel } from "@orbit/ui/components/ui/field";
import { Textarea } from "@orbit/ui/components/ui/textarea";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupText,
} from "@orbit/ui/components/ui/input-group";
import type { Box, Mask } from "./masks";

interface MaskTextFieldsProps {
  /** Occlusion shape currently being edited. */
  mask: Mask;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (box: Box) => void;
}

export function MaskTextFields({ mask, disabled, change }: MaskTextFieldsProps) {
  const { draft, setDraft, error } = useMaskTextDraft(mask.text ?? "");
  return (
    <FieldGroup className="gap-2">
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="mask-label-text">Label text</FieldLabel>
        <Textarea
          id="mask-label-text"
          ref={(node) => {
            node?.setCustomValidity(error ?? "");
          }}
          value={draft}
          aria-invalid={!!error}
          disabled={disabled}
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            const invalid = !value.trim() || value.includes("}}");
            event.currentTarget.setCustomValidity(
              invalid ? "Enter label text without Anki's closing marker (}})." : "",
            );
            if (!invalid) change({ ...mask, text: value });
          }}
        />
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <Field orientation="horizontal" className="w-fit">
        <FieldLabel htmlFor="mask-label-size">Text size</FieldLabel>
        <InputGroup className="w-24">
          <InputGroupInput
            id="mask-label-size"
            type="number"
            min=".1"
            max="100"
            step=".1"
            key={`${mask.start}:${mask.fs}`}
            defaultValue={Number(((mask.fs ?? 0.04) * 100).toFixed(2))}
            disabled={disabled}
            onBlur={(event) => {
              const value = event.currentTarget.valueAsNumber;
              if (Number.isFinite(value) && value >= 0.1 && value <= 100)
                change({ ...mask, fs: value / 100 });
              else event.currentTarget.value = String((mask.fs ?? 0.04) * 100);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>%</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </Field>
    </FieldGroup>
  );
}
