import { LabeledField } from "@orbit/ui/components/labeled-field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { SelectField } from "@orbit/ui/components/select-field";
import { Input } from "@orbit/ui/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@orbit/ui/components/ui/field";
import { useId } from "react";
import { mapType } from "./mapping";
import type { DeckRow, ImportOptions, TextPreview } from "@orbit/contracts";

interface Props {
  /** File selected for this operation. */
  file: TextPreview;
  /** Settings that control this operation. */
  options: ImportOptions;
  /** Decks included in this import settings. */
  decks: DeckRow[];
  /** Applies only the supplied changes to the draft. */
  patch: (change: Partial<ImportOptions>) => void;
  /** Parses the input using the selected delimiter. */
  parse: (delimiter: number) => void;
}
const separators = ["Tab", "Pipe", "Semicolon", "Colon", "Comma", "Space"];
export function ImportSettings({ file, options: o, decks, patch, parse }: Props) {
  const htmlId = useId();
  function changeType(value: string) {
    patch(mapType(file, o, Number(value) || null));
  }
  return (
    <FieldGroup className="gap-4 p-4">
      <LabeledField label="Separator">
        {(id) => (
          <SelectField
            size="default"
            className="w-full max-w-none"
            id={id}
            value={file.delimiter}
            disabled={file.fixedDelimiter}
            changeAction={(selectionValue) => parse(Number(selectionValue))}
            items={separators.map((name, i) => ({ label: name, value: i }))}
          />
        )}
      </LabeledField>
      <LabeledField label="Deck">
        {(id) => (
          <SelectField
            size="default"
            className="w-full max-w-none"
            id={id}
            value={o.deckId ?? ""}
            onValueChange={(selectionValue) => patch({ deckId: Number(selectionValue) || null })}
            items={[
              ...(file.deckColumn > 0 || file.deckName
                ? [{ label: file.deckName || "From column " + file.deckColumn, value: "" }]
                : []),
              ...(file.decks
                ? file.decks.map((deck) => ({ label: deck.name, value: deck.id }))
                : decks.map((deck) => ({
                    label: "　".repeat(deck.depth) + deck.name,
                    value: deck.id,
                  }))),
            ]}
          />
        )}
      </LabeledField>
      <LabeledField label="Note type">
        {(id) => (
          <SelectField
            size="default"
            className="w-full max-w-none"
            id={id}
            value={o.typeId ?? ""}
            onValueChange={(selectionValue) => changeType(selectionValue)}
            items={[
              ...(file.typeColumn ? [{ label: "From column " + file.typeColumn, value: "" }] : []),
              ...(file.types.map((t) => ({ label: t.name, value: t.id })) ?? []),
            ]}
          />
        )}
      </LabeledField>
      <LabeledField label="Existing notes">
        {(id) => (
          <SelectField
            size="default"
            className="w-full max-w-none"
            id={id}
            value={o.duplicates}
            onValueChange={(selectionValue) => patch({ duplicates: Number(selectionValue) })}
            items={[
              { label: "Update", value: 0 },
              { label: "Preserve existing", value: 1 },
              { label: "Add as new", value: 2 },
            ]}
          />
        )}
      </LabeledField>
      <LabeledField label="Match scope">
        {(id) => (
          <SelectField
            size="default"
            className="w-full max-w-none"
            id={id}
            value={o.scope}
            onValueChange={(selectionValue) => patch({ scope: Number(selectionValue) })}
            items={[
              { label: "Note type", value: 0 },
              { label: "Note type and deck", value: 1 },
            ]}
          />
        )}
      </LabeledField>
      <Field orientation="horizontal" className="html-import">
        <Checkbox
          id={htmlId}
          checked={o.html}
          disabled={file.fixedHtml}
          onCheckedChange={(checked) => patch({ html: checked })}
        />
        <FieldLabel htmlFor={htmlId}>Allow HTML in fields</FieldLabel>
      </Field>
      <LabeledField label="Tag all notes">
        {(id) => <Input id={id} value={o.tags} onChange={(e) => patch({ tags: e.target.value })} />}
      </LabeledField>
      <LabeledField label="Tag updated notes">
        {(id) => (
          <Input
            id={id}
            value={o.updatedTags}
            onChange={(e) => patch({ updatedTags: e.target.value })}
          />
        )}
      </LabeledField>
    </FieldGroup>
  );
}
