import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@orbit/ui/components/ui/accordion";
import { Search } from "lucide-react";
import {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
} from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { InputGroup, InputGroupInput, InputGroupAddon } from "@orbit/ui/components/ui/input-group";
import { Setting, type SettingProps } from "./setting";
export function TrainingFields(props: SettingProps) {
  const { original, draft, errors, edit } = props;
  const custom =
    !!(draft.paramSearch ?? original.paramSearch) ||
    !!(draft.ignoreRevlogsBeforeDate ?? original.ignoreRevlogsBeforeDate);
  return (
    <Accordion>
      <AccordionItem value="history">
        <AccordionTrigger>
          {custom ? "Training history · Custom scope" : "Training history"}
        </AccordionTrigger>
        <AccordionContent>
          <FieldGroup className="gap-3">
            <Setting field="historicalRetention" {...props} />
            <p className="text-xs text-muted-foreground">
              Estimated retention before recorded review history. Used by FSRS when earlier reviews
              are missing; this is not your desired retention target.
            </p>
            <Field data-invalid={errors.has("paramSearch")}>
              <FieldLabel htmlFor="training-search">Training search</FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput
                  id="training-search"
                  value={String(draft.paramSearch ?? original.paramSearch)}
                  placeholder="All non-suspended cards in this preset"
                  onChange={(event) => edit("paramSearch", event.target.value)}
                  aria-invalid={errors.has("paramSearch")}
                  aria-describedby="training-search-help"
                />
              </InputGroup>
              <FieldDescription id="training-search-help">
                Optional Anki search for optimization and evaluation. Save changes before
                recalculating.
              </FieldDescription>
              {errors.has("paramSearch") && <FieldError>{errors.get("paramSearch")}</FieldError>}
            </Field>
            <Field data-invalid={errors.has("ignoreRevlogsBeforeDate")}>
              <FieldLabel htmlFor="training-cutoff">Ignore cards reviewed before</FieldLabel>
              <Input
                id="training-cutoff"
                placeholder="YYYY-MM-DD"
                value={String(draft.ignoreRevlogsBeforeDate ?? original.ignoreRevlogsBeforeDate)}
                onChange={(event) => edit("ignoreRevlogsBeforeDate", event.target.value)}
                aria-invalid={errors.has("ignoreRevlogsBeforeDate")}
                aria-describedby="training-cutoff-help"
              />
              <FieldDescription id="training-cutoff-help">
                Exclude cards whose learning history starts before this date. Leave blank to use all
                history. Reviews are not deleted.
              </FieldDescription>
              {errors.has("ignoreRevlogsBeforeDate") && (
                <FieldError>{errors.get("ignoreRevlogsBeforeDate")}</FieldError>
              )}
            </Field>
          </FieldGroup>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
