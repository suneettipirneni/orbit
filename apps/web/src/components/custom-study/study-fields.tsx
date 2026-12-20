import { LabeledField } from "@orbit/ui/components/labeled-field";
import { Field, FieldLabel, FieldSet } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import {
  cramKinds,
  studyModes,
  type CustomStudyOptions,
  type CramKind,
  type StudyMode,
} from "@orbit/contracts";
import { modeLabels, type useStudyDraft } from "./use-study-draft";
import { TagRules } from "./tag-rules";
const kinds = {
  new: "New cards",
  due: "Due cards",
  review: "Review cards",
  all: "All cards · preview",
};
const periods = {
  forgotten: "Again within the last",
  ahead: "Due within the next",
  preview: "Added within the last",
};
interface StudyFieldsProps {
  /** Original study fields input before local changes. */
  source: CustomStudyOptions;
  /** Form element that owns the input. */
  form: ReturnType<typeof useStudyDraft>;
}

export function StudyFields({ source, form }: StudyFieldsProps) {
  const { draft, limit, min, max } = form;
  const { mode } = draft;
  const counts = mode === "newLimit" ? source.newCards : source.reviewCards;
  const amountLabel = limit
    ? "Adjust limit by"
    : mode === "cram"
      ? "Card limit"
      : periods[mode as keyof typeof periods];
  return (
    <form
      id="custom-study"
      className="custom-study"
      onSubmit={(e) => {
        e.preventDefault();
        void form.apply();
      }}
    >
      <FieldSet disabled={draft.busy}>
        <LabeledField label="Study mode">
          {(id) => (
            <SelectField
              id={id}
              autoFocus
              value={mode}
              onValueChange={(selectionValue) => form.mode(selectionValue as StudyMode)}
              items={studyModes.map((m) => ({ label: modeLabels[m], value: m }))}
            />
          )}
        </LabeledField>
        {mode === "cram" && (
          <LabeledField label="Card state">
            {(id) => (
              <SelectField
                id={id}
                value={draft.kind}
                onValueChange={(selectionValue) =>
                  form.patch({ kind: selectionValue as CramKind, error: "" })
                }
                items={cramKinds.map((k) => ({ label: kinds[k], value: k }))}
              />
            )}
          </LabeledField>
        )}
        <Field className="study-amount">
          <FieldLabel htmlFor="study-amount">{amountLabel}</FieldLabel>
          <InputGroup className="max-w-36">
            <InputGroupInput
              id="study-amount"
              className="tabular-nums"
              type="number"
              aria-describedby="study-unit"
              required
              min={min}
              max={max}
              step={1}
              value={draft.amount}
              onChange={(e) => form.patch({ amount: e.target.value, error: "" })}
            />
            <InputGroupAddon align="inline-end" id="study-unit">
              {limit || mode === "cram" ? "cards" : "days"}
            </InputGroupAddon>
          </InputGroup>
        </Field>
        {limit ? (
          <section>
            <h3>{mode === "newLimit" ? "Available new cards" : "Available review cards"}</h3>
            <dl className="study-availability">
              <div>
                <dt>This deck</dt>
                <dd>{counts[0].toLocaleString()}</dd>
              </div>
              <div>
                <dt>Subdecks</dt>
                <dd>{counts[1].toLocaleString()}</dd>
              </div>
            </dl>
            <p>Applies to today’s limit. Enter a negative number to reduce it.</p>
          </section>
        ) : (
          <>
            {mode === "cram" && (
              <TagRules
                rules={draft.tags}
                change={form.tag}
                query={draft.query}
                setQuery={(query) => form.patch({ query })}
              />
            )}
            <p>
              {source.existingSession
                ? "Applying these settings replaces the cards in "
                : "Matching cards will appear in "}
              <strong>{source.sessionName}</strong>.
            </p>
            {source.total === 0 && <p>This deck and its subdecks contain no cards.</p>}
          </>
        )}
      </FieldSet>
    </form>
  );
}
