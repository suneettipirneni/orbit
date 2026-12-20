import { useAsyncRead } from "@orbit/react-hooks";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { useReducer, useRef } from "react";
import { AnkiCard, type AnkiCardHandle } from "@orbit/anki.js/react";
import type { EditableNote, LayoutPreview } from "@orbit/contracts";
import { loadLayout } from "../template-editor/load-layout";
import { useTemplatePreview } from "../template-editor/use-template-preview";

interface DraftFaceProps {
  /** Isolated frame used to display the rendered card. */
  frame: string;
  /** Input supplied to this operation. */
  input: LayoutPreview;
  /** Reports the edited value to the owner. */
  change: (side: LayoutPreview["side"], typed?: string) => void;
}

export function DraftFace({ frame, input, change }: DraftFaceProps) {
  const card = useRef<AnkiCardHandle>(null);
  const { face, source } = useTemplatePreview(input);
  return (
    <>
      <ViewSwitch
        label="Draft preview side"
        value={input.side}
        className="draft-faces"
        options={[
          { value: "question", label: "Front", name: "Preview front" },
          { value: "answer", label: "Back", name: "Preview back" },
        ]}
        onChange={(side) => {
          if (
            side === "answer" &&
            input.side === "question" &&
            face?.html.includes("typeans") &&
            card.current
          )
            card.current.reveal();
          else change(side);
        }}
      />
      <div className="draft-face">
        <Read
          source={source}
          fallback={<Skeleton role="status" aria-label="Rendering card" className="h-32 w-full" />}
          failure={(error) => (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        >
          {(face) => (
            <AnkiCard
              ref={card}
              frameUrl={frame}
              face={face}
              title="Draft card content"
              onReveal={(typed) => change("answer", typed)}
            />
          )}
        </Read>
      </div>
    </>
  );
}

interface DraftPreviewProps {
  /** Note associated with the current card or edit. */
  note: EditableNote;
  /** Values in display order. */
  values: string[];
  /** Tags attached to the notes. */
  tags: string;
}

export function DraftPreview({ note, values, tags }: DraftPreviewProps) {
  const { source: read, error } = useAsyncRead(loadLayout, note.modelId, note.templates);
  const [s, patch] = useReducer(
    (
      previous: { index: number; side: LayoutPreview["side"]; typed: string },
      change: Partial<typeof previous>,
    ) => ({ ...previous, ...change }),
    {
      index: note.cloze ? 0 : Math.min(note.ordinal ?? 0, note.templates.length - 1),
      side: "question",
      typed: "",
    },
  );
  return (
    <aside className="draft-preview" aria-label="Live card preview">
      <header>
        <h3 className="text-control font-semibold">Card preview</h3>
      </header>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : (
        <Read
          source={read}
          fallback={<Skeleton role="status" aria-label="Loading preview" className="h-32 w-full" />}
        >
          {(source) => (
            <>
              {source.layout.templates.length === 1 ? (
                <p
                  className="draft-template-caption truncate text-caption text-muted-foreground"
                  title={source.layout.templates[0].name}
                >
                  {source.layout.templates[0].name}
                </p>
              ) : (
                <Field orientation="horizontal" className="draft-template">
                  <FieldLabel htmlFor="draft-template">Template</FieldLabel>
                  <SelectField
                    id="draft-template"
                    aria-label="Preview template"
                    value={s.index}
                    onValueChange={(selectionValue) =>
                      patch({ index: Number(selectionValue), side: "question", typed: "" })
                    }
                    items={source.layout.templates.map((t, i) => ({ label: t.name, value: i }))}
                  />
                </Field>
              )}
              <DraftFace
                frame={source.frame}
                input={{
                  modelId: note.modelId,
                  revision: source.layout.revision,
                  css: source.layout.css,
                  templates: source.layout.templates,
                  index: s.index,
                  ordinal: note.cloze ? (note.ordinal ?? 0) : s.index,
                  side: s.side,
                  noteId: note.id,
                  values,
                  tags,
                  typedAnswer: s.typed,
                }}
                change={(side, typed = "") => patch({ side, typed })}
              />
            </>
          )}
        </Read>
      )}
    </aside>
  );
}
