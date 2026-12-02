import { Field, FieldLabel, FieldSet } from "@orbit/ui/components/ui/field";
import { Button } from "@orbit/ui/button";
import { Input } from "@orbit/ui/components/ui/input";
import { InputGroup, InputGroupTextarea } from "@orbit/ui/components/ui/input-group";
import type { CardScope, SavedSearch } from "@orbit/contracts";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { StateFilter } from "../card-browser/state-filter";

export interface Expression {
  query: string;
  scope: CardScope;
}
interface Props {
  original?: SavedSearch;
  current: Expression;
  busy: boolean;
  submit: (name: string, expression: Expression) => void;
  remove: () => void;
}
export function SavedSearchForm({ original, current, busy, submit, remove }: Props) {
  const [expression, setExpression] = useState<Expression>(
    original ? { query: original.query, scope: "all" } : current,
  );
  return (
    <form
      id="saved-search-form"
      className="saved-search-form"
      onSubmit={(e) => {
        e.preventDefault();
        const name = new FormData(e.currentTarget).get("name");
        if (typeof name === "string") submit(name, expression);
      }}
    >
      <FieldSet disabled={busy}>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="saved-name">Name</FieldLabel>
          <Input
            id="saved-name"
            name="name"
            defaultValue={original?.name}
            placeholder="Search name"
            required
            autoFocus
            autoComplete="off"
          />
        </Field>
        <Field className="gap-1.5">
          <div className="query-label">
            <FieldLabel htmlFor="saved-query">Search expression</FieldLabel>
            {original &&
              (expression.query !== current.query || expression.scope !== current.scope) && (
                <Button variant="ghost" type="button" onClick={() => setExpression(current)}>
                  Use current search
                </Button>
              )}
          </div>
          <InputGroup className="mb-2">
            <InputGroupTextarea
              className="resize-y"
              id="saved-query"
              value={expression.query}
              placeholder="All cards"
              spellCheck={false}
              rows={3}
              onChange={(e) => setExpression({ ...expression, query: e.target.value })}
            />
          </InputGroup>
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="saved-scope">Browser view</FieldLabel>
          <StateFilter
            id="saved-scope"
            value={expression.scope}
            change={(scope) => setExpression({ ...expression, scope })}
            label="Browser view"
          />
        </Field>
        {original && (
          <Button variant="ghost" type="button" className="remove-saved" onClick={remove}>
            <Trash2 />
            Remove saved search
          </Button>
        )}
      </FieldSet>
    </form>
  );
}
