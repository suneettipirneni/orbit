import { useId } from "react";
import { easyDayNames, easyDaysOrDefault } from "@orbit/contracts";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@orbit/ui/components/ui/accordion";
import {
  Field,
  FieldTitle,
  FieldDescription,
  FieldError,
  FieldGroup,
} from "@orbit/ui/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import type { SettingProps } from "./setting";
const choices = [
  { value: 0, label: "Minimum" },
  { value: 0.5, label: "Reduced" },
  { value: 1, label: "Normal" },
];
export function EasyDays({ original, draft, errors, edit }: SettingProps) {
  const id = useId();
  const values =
    draft.easyDaysPercentages === undefined
      ? easyDaysOrDefault(original.easyDaysPercentages)
      : easyDaysOrDefault(JSON.parse(String(draft.easyDaysPercentages)));
  const reduced = values.filter((n) => n < 1).length;
  return (
    <Accordion>
      <AccordionItem value="easy-days">
        <AccordionTrigger>Easy days{reduced ? ` · ${reduced} lighter` : ""}</AccordionTrigger>
        <AccordionContent>
          <FieldGroup className="gap-2">
            <FieldDescription>
              Adjust future review intervals to favor some weekdays. Existing due dates stay
              unchanged unless you enable Reschedule cards on change in FSRS.
            </FieldDescription>
            {easyDayNames.map((day, index) => (
              <Field orientation="horizontal" className="items-center justify-between" key={day}>
                <FieldTitle id={`${id}-${index}`}>{day}</FieldTitle>
                <ToggleGroup
                  aria-labelledby={`${id}-${index}`}
                  size="sm"
                  variant="outline"
                  spacing={0}
                  value={[String(values[index])]}
                  onValueChange={(selected) => {
                    if (selected.length)
                      edit(
                        "easyDaysPercentages",
                        JSON.stringify(
                          values.map((value, i) => (i === index ? Number(selected[0]) : value)),
                        ),
                      );
                  }}
                >
                  {choices.map((choice) => (
                    <ToggleGroupItem key={choice.value} value={String(choice.value)}>
                      {choice.label}
                    </ToggleGroupItem>
                  ))}
                  {!choices.some((choice) => choice.value === values[index]) && (
                    <ToggleGroupItem value={String(values[index])}>
                      Custom {Math.round(values[index] * 100)}%
                    </ToggleGroupItem>
                  )}
                </ToggleGroup>
              </Field>
            ))}
            {!values.some((n) => n === 1) && (
              <FieldDescription>
                Keep at least one Normal day for a useful contrast. Reducing every day equally does
                not reduce the total workload.
              </FieldDescription>
            )}
            {errors.has("easyDaysPercentages") && (
              <FieldError>{errors.get("easyDaysPercentages")}</FieldError>
            )}
          </FieldGroup>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
