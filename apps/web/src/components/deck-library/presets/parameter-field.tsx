import { useState } from "react";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@orbit/ui/components/ui/accordion";
import { Field, FieldLabel, FieldDescription, FieldError } from "@orbit/ui/components/ui/field";
import { Textarea } from "@orbit/ui/components/ui/textarea";
import { Button } from "@orbit/ui/button";
import { displayValue } from "./draft";
import type { SettingProps } from "./setting";

interface ParameterFieldProps extends SettingProps {
  /** Whether the change is awaiting application. */
  staged: boolean;
}

export function ParameterField({ original, draft, errors, edit, staged }: ParameterFieldProps) {
  const [unlocked, setUnlocked] = useState(false);
  const value = String(draft.fsrsParams6 ?? displayValue("fsrsParams6", original.fsrsParams6));
  const error = errors.get("fsrsParams6");
  return (
    <Accordion>
      <AccordionItem value="parameters">
        <AccordionTrigger>Model parameters</AccordionTrigger>
        <AccordionContent>
          <Field data-invalid={!!error}>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="fsrs-parameters">FSRS parameters</FieldLabel>
              <Button
                size="xs"
                variant="ghost"
                disabled={staged}
                onClick={() => (unlocked ? edit("fsrsParams6", "") : setUnlocked(true))}
              >
                {unlocked ? "Use default parameters" : "Edit parameters"}
              </Button>
            </div>
            <Textarea
              id="fsrs-parameters"
              value={value}
              readOnly={!unlocked || staged}
              rows={4}
              placeholder="Default FSRS parameters"
              spellCheck={false}
              aria-invalid={!!error}
              aria-describedby={error ? "fsrs-parameters-error" : "fsrs-parameters-help"}
              onChange={(event) => edit("fsrsParams6", event.target.value)}
            />
            <FieldDescription id="fsrs-parameters-help">
              {staged
                ? "Optimized parameters are ready. Save and reopen to inspect or edit them."
                : "Optimization is recommended. Manual changes affect scheduling for every deck using this preset. Paste 17, 19 or 21 comma-separated numbers, or clear to use defaults."}
            </FieldDescription>
            {error && <FieldError id="fsrs-parameters-error">{error}</FieldError>}
          </Field>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
