import { LabeledField } from "@orbit/ui/components/labeled-field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Switch } from "@orbit/ui/components/ui/switch";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import { useState } from "react";
import type { FilteredDraft, FilteredOptions, FilterTerm } from "@orbit/contracts";

interface FilterSettingsProps {
  /** Unsaved changes being edited. */
  draft: FilteredDraft;
  /** Settings that control this operation. */
  options: FilteredOptions;
  /** Applies only the supplied changes to the draft. */
  patch: (delta: Partial<FilteredDraft>) => void;
  /** Applies the new term. */
  changeTerm: (i: number, delta: Partial<FilterTerm>) => void;
}

export function FilterSettings({ draft, options, patch, changeTerm }: FilterSettingsProps) {
  const [second, setSecond] = useState(options.second);
  return (
    <div className="filter-settings">
      <h2>Deck settings</h2>
      <LabeledField label="Deck name">
        {(id) => (
          <Input
            id={id}
            required
            maxLength={256}
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        )}
      </LabeledField>
      {draft.terms.map((term, i) => (
        <div className="term-settings" key={i}>
          <h3>{i > 0 ? "Second filter" : "Card selection"}</h3>
          <LabeledField label="Card limit">
            {(id) => (
              <Input
                id={id}
                type="number"
                aria-label={i ? "Second card limit" : "Card limit"}
                min={1}
                max={99999}
                required
                value={term.limit || ""}
                onChange={(e) => changeTerm(i, { limit: Number(e.target.value) })}
              />
            )}
          </LabeledField>
          <LabeledField label="Order">
            {(id) => (
              <SelectField
                id={id}
                aria-label={i ? "Second sort order" : "Sort order"}
                value={term.order}
                onValueChange={(selectionValue) => changeTerm(i, { order: Number(selectionValue) })}
                items={options.orders.map((o) => ({ label: o.label, value: o.id }))}
              />
            )}
          </LabeledField>
        </div>
      ))}
      <LabeledField orientation="horizontal" label="Use a second filter">
        {(id) => (
          <Checkbox
            id={id}
            checked={draft.terms.length === 2}
            onCheckedChange={(checked) => {
              if (!checked) setSecond(draft.terms[1]);
              patch({ terms: checked ? [draft.terms[0], second] : draft.terms.slice(0, 1) });
            }}
          />
        )}
      </LabeledField>
      <LabeledField orientation="horizontal" label="Allow an empty deck">
        {(id) => (
          <Checkbox
            id={id}
            checked={draft.allowEmpty}
            onCheckedChange={(checked) => patch({ allowEmpty: checked })}
          />
        )}
      </LabeledField>
      <div className="filter-scheduling">
        <h3>Review scheduling</h3>
        <LabeledField orientation="horizontal" label="Reschedule after review">
          {(id) => (
            <Switch
              id={id}
              className="order-last"
              checked={draft.reschedule}
              onCheckedChange={(checked) => patch({ reschedule: checked })}
            />
          )}
        </LabeledField>
        <p>
          {draft.reschedule
            ? "Answers update the cards’ home schedules."
            : "Practice cards without changing their home schedules."}
        </p>
        {!draft.reschedule && (
          <div className="filter-delays">
            {(["again", "hard", "good"] as const).map((k) => (
              <LabeledField key={k} label={<>{k} (s)</>}>
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={0}
                    max={99999}
                    required
                    value={draft[k]}
                    onChange={(e) => patch({ [k]: Number(e.target.value) })}
                  />
                )}
              </LabeledField>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
