import { Search } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { SelectField } from "@orbit/ui/components/select-field";
import type { useDuplicateCriteria } from "./use-duplicate-criteria";

interface DuplicateSearchFormProps {
  /** Conditions used to select matching records. */
  criteria: ReturnType<typeof useDuplicateCriteria>;
  /** Submits the current form values. */
  submit: () => void;
}

export function DuplicateSearchForm({ criteria, submit }: DuplicateSearchFormProps) {
  const { field, fields, choose, query, setQuery } = criteria;
  return (
    <form
      className="flex min-w-0 flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (field) submit();
      }}
    >
      <Field className="w-fit min-w-0 max-w-full gap-1">
        <FieldLabel htmlFor="duplicate-field">Field</FieldLabel>
        <SelectField
          size="default"
          className="max-w-full"
          id="duplicate-field"
          aria-label="Duplicate field"
          value={field}
          onValueChange={choose}
          items={fields.map((value) => ({ value, label: value }))}
        />
      </Field>
      <Field className="min-w-[min(100%,12rem)] flex-1 gap-1">
        <FieldLabel htmlFor="duplicate-query">Limit to search</FieldLabel>
        <InputGroup>
          <InputGroupInput
            id="duplicate-query"
            type="search"
            aria-label="Limit duplicate check to an Anki search"
            placeholder="Entire collection"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
      </Field>
      <Button type="submit" disabled={!field}>
        Find duplicates
      </Button>
    </form>
  );
}
