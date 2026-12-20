import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldContent, FieldLabel, FieldDescription } from "@orbit/ui/components/ui/field";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@orbit/ui/components/ui/accordion";
interface SubdeckScopeProps {
  /** Names available for selection. */
  names: string[];
  /** Whether the control is currently checked. */
  checked: boolean;
  /** Reports the edited value to the owner. */
  change: (checked: boolean) => void;
}

export function SubdeckScope({ names, checked, change }: SubdeckScopeProps) {
  if (!names.length) return null;
  return (
    <Field orientation="horizontal">
      <Checkbox
        id="preset-subdecks"
        checked={checked}
        onCheckedChange={(value) => change(value === true)}
      />
      <FieldContent>
        <FieldLabel htmlFor="preset-subdecks">
          Apply to {names.length} subdeck{names.length === 1 ? "" : "s"}
        </FieldLabel>
        <FieldDescription>
          Also copies this deck’s daily-limit and retention overrides, replacing each subdeck’s
          overrides.
        </FieldDescription>
        <Accordion>
          <AccordionItem value="scope">
            <AccordionTrigger>Affected subdecks</AccordionTrigger>
            <AccordionContent>
              <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto text-control text-muted-foreground">
                {names.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </FieldContent>
    </Field>
  );
}
