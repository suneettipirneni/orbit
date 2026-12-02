import { DeckPath } from "../deck-library/deck-path";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@orbit/ui/components/ui/collapsible";
import { Button } from "@orbit/ui/button";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { DeckMark } from "../deck-library/deck-mark";
import { TemplateEditor } from "../template-editor/template-editor";
import { useState } from "react";
import { ChevronDown, FileText } from "lucide-react";
import type { EditableNote, CreationOptions, NoteTemplate } from "@orbit/contracts";

export interface Destination {
  options: CreationOptions;
  deckId: number;
  modelId: number;
  chooseDeck(id: number): void;
  chooseModel(id: number): void;
}

export function EditorContext({
  templatesSaved,
  note,
  destination,
  values,
  tags,
  disabled,
}: {
  templatesSaved: (modelId: number, templates: NoteTemplate[]) => void;
  note: EditableNote;
  destination?: Destination;
  values: string[];
  tags: string;
  disabled: boolean;
}) {
  const [inspect, setInspect] = useState(false);
  const [index, setIndex] = useState<number>();
  return (
    <>
      <Collapsible open={inspect} onOpenChange={setInspect} className="contents">
        <div className="editor-context">
          <Field
            orientation="horizontal"
            className="min-w-0 max-w-full gap-1.5 *:data-[slot=field-label]:flex-none min-[1100px]:flex-col min-[1100px]:items-stretch min-[1100px]:gap-2"
          >
            <FieldLabel htmlFor="editor-destination-deck">Deck</FieldLabel>
            {destination ? (
              <SelectField
                id="editor-destination-deck"
                aria-label="Deck"
                leading={
                  <DeckMark
                    name={
                      destination.options.decks.find((d) => d.id === destination.deckId)?.name ??
                      note.deck
                    }
                  />
                }
                className="min-w-0 max-w-full flex-1"
                disabled={disabled}
                value={destination.deckId}
                onValueChange={(value) => destination.chooseDeck(Number(value))}
                items={destination.options.decks.map((d) => ({ label: d.name, value: d.id }))}
              />
            ) : (
              <span className="context-value">
                <DeckMark name={note.deck} />
                <DeckPath name={note.deck} compact />
              </span>
            )}
          </Field>
          <Field
            orientation="horizontal"
            className="min-w-0 max-w-full gap-1.5 *:data-[slot=field-label]:flex-none min-[1100px]:flex-col min-[1100px]:items-stretch min-[1100px]:gap-2"
          >
            <FieldLabel htmlFor="editor-destination-model">Note type</FieldLabel>
            {destination ? (
              <SelectField
                id="editor-destination-model"
                aria-label="Note type"
                leading={<FileText />}
                className="min-w-0 max-w-full flex-1"
                disabled={disabled}
                value={destination.modelId}
                onValueChange={(value) => destination.chooseModel(Number(value))}
                items={destination.options.models.map((m) => ({ label: m.name, value: m.id }))}
              />
            ) : (
              <span className="context-value">
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate" title={note.noteType}>
                  {note.noteType}
                </span>
              </span>
            )}
          </Field>
          <CollapsibleTrigger
            aria-label="Fields & templates"
            title="Fields & templates"
            render={
              <Button
                variant="ghost"
                size="sm"
                type="button"
                className="inspect-schema min-w-0 max-w-full"
              />
            }
          >
            <span className="min-w-0 flex-1 text-left">Fields &amp; templates</span>
            <ChevronDown data-icon="inline-end" />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent
          className="schema-panel"
          role="region"
          aria-label="Fields and templates"
        >
          <div>
            <h3>Fields</h3>
            {note.fields.map((field, i) => (
              <Button
                variant="ghost"
                type="button"
                key={field.name}
                onClick={() => {
                  const input = document.getElementById("note-field-" + i);
                  if (input?.closest("[hidden]"))
                    input
                      .closest(".note-field")
                      ?.querySelector<HTMLButtonElement>(".field-disclosure")
                      ?.click();
                  requestAnimationFrame(() => input?.focus());
                }}
              >
                {field.name}
              </Button>
            ))}
          </div>
          <div>
            <h3>Card templates</h3>
            <Button
              variant="ghost"
              type="button"
              disabled={disabled}
              onClick={() => setIndex(note.cloze ? 0 : (note.ordinal ?? 0))}
            >
              Edit templates…
            </Button>
            {note.templates.map((t, i) => (
              <Collapsible key={t.name}>
                <CollapsibleTrigger render={<Button size="sm" variant="ghost" type="button" />}>
                  {t.name}
                  <ChevronDown />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <strong>Front template</strong>
                  <pre>{t.front}</pre>
                  <strong>Back template</strong>
                  <pre>{t.back}</pre>
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={disabled}
                    onClick={() => setIndex(i)}
                  >
                    Edit template…
                  </Button>
                </CollapsibleContent>
              </Collapsible>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
      {index !== undefined && (
        <TemplateEditor
          start={index}
          note={note}
          values={values}
          tags={tags}
          close={() => setIndex(undefined)}
          saved={(templates) => {
            templatesSaved(note.modelId, templates);
            setIndex(undefined);
          }}
        />
      )}
    </>
  );
}
