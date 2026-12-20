import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { SelectField } from "@orbit/ui/components/select-field";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { usePreviewSize } from "./use-preview-size";
import { useRef, useState } from "react";
import { AnkiCard, type AnkiCardHandle } from "@orbit/anki.js/react";
import type { LayoutPreview } from "@orbit/contracts";
import { useTemplatePreview } from "./use-template-preview";

interface PreviewPanelProps {
  /** Isolated frame used to display the rendered card. */
  frame: string;
  /** Input supplied to this operation. */
  input: LayoutPreview;
  /** Applies the new ordinal. */
  changeOrdinal: (n: number) => void;
  /** Applies the new side. */
  changeSide: (side: LayoutPreview["side"], typed?: string) => void;
}

export function PreviewPanel({ frame, input, changeSide, changeOrdinal }: PreviewPanelProps) {
  const [width, setWidth] = useState(400);
  const { viewport, style } = usePreviewSize(width);
  const card = useRef<AnkiCardHandle>(null);
  const { face, source } = useTemplatePreview(input);
  return (
    <section className="layout-preview" aria-label="Card preview">
      <header>
        <span className="text-control font-medium">Preview</span>
        <ViewSwitch
          label="Preview side"
          value={input.side}
          options={[
            { value: "question", label: "Front" },
            { value: "answer", label: "Back" },
          ]}
          onChange={(side) => {
            if (side === "answer" && input.side === "question" && card.current)
              card.current.reveal();
            else changeSide(side);
          }}
        />
        {face && face.deletions.length > 1 && (
          <SelectField
            aria-label="Cloze deletion"
            value={face.ordinal + 1}
            onValueChange={(selectionValue) => changeOrdinal(Number(selectionValue) - 1)}
            items={face.deletions.map((n) => ({ label: "Cloze " + n, value: n }))}
          />
        )}
        <Field orientation="horizontal" className="w-auto">
          <FieldLabel htmlFor="template-device-width" className="sr-only">
            Device width
          </FieldLabel>
          <SelectField
            id="template-device-width"
            aria-label="Device width"
            value={width}
            onValueChange={(selectionValue) => setWidth(Number(selectionValue))}
            items={[320, 400, 600].map((n) => ({ label: n + " px", value: n }))}
          />
        </Field>
      </header>
      <div className="layout-preview-body">
        <div className="layout-viewport" ref={viewport}>
          <div className="layout-card" style={style}>
            <Read
              source={source}
              fallback={
                <Skeleton role="status" aria-label="Rendering card" className="h-32 w-full" />
              }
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
                  title="Template preview"
                  onReveal={(typed) => changeSide("answer", typed)}
                />
              )}
            </Read>
          </div>
        </div>
      </div>
    </section>
  );
}
