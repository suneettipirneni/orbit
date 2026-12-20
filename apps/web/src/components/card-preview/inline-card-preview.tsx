import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AnkiCard,
  prepareInlineFrame,
  type AnkiCardHandle,
  type CardSide,
  type RenderedFace,
} from "@orbit/anki-renderer";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { type prepareFace, usePreviewFace } from "./use-preview-face";

interface Props {
  initial?: ReturnType<typeof prepareFace>;
  cardId: number;
  revision: number;
  alternate: "Fields" | "Text";
  children: ReactNode;
}

export function InlineCardPreview(props: Props) {
  // Never carry typed input, template scripts or a previous face across edits.
  return <Preview key={props.cardId + ":" + props.revision} {...props} />;
}

function Preview({ cardId, alternate, children, initial }: Props) {
  const card = useRef<AnkiCardHandle>(null);
  const [side, setSide] = useState<CardSide | "text">("question");
  const [typed, setTyped] = useState("");
  const [ready, setReady] = useState<RenderedFace>();
  const [height, setHeight] = useState(80);
  const { result, face, error } = usePreviewFace(
    cardId,
    side === "answer" ? side : "question",
    typed,
    0,
    initial,
  );
  const loading = !face || ready !== face || face.side !== side;

  const frame = !loading && result?.frame;
  useEffect(() => {
    if (frame) return prepareInlineFrame(frame);
  }, [frame]);

  function change(next: typeof side) {
    if (side === next) return;
    if (next === "answer" && side === "question" && !loading && !result?.card.answer) {
      card.current?.reveal();
      return;
    }
    if (next === "text") setReady(undefined);
    setTyped("");
    setSide(next);
  }

  return (
    <div className="inline-card-preview min-w-0">
      <ViewSwitch
        label="Card preview"
        value={side}
        options={[
          { value: "question", label: "Front" },
          { value: "answer", label: "Back" },
          { value: "text", label: alternate },
        ]}
        onChange={change}
        className="mx-auto mb-2"
      />
      {side === "text" || error ? (
        <>
          {error && (
            <p role="alert" className="text-control text-destructive">
              {error}
            </p>
          )}
          {children}
        </>
      ) : (
        <div
          className="relative min-h-16 max-h-[50dvh] overflow-hidden rounded-control"
          style={{ height: face && !face.stock ? 260 : height }}
        >
          {loading && (
            <Skeleton role="status" aria-label="Rendering card" className="absolute inset-0" />
          )}
          {result && face && (
            <div className="h-full" inert={loading} style={{ opacity: loading ? 0 : 1 }}>
              <AnkiCard
                ref={card}
                presentation="inline"
                title="Card preview"
                frameUrl={result.frame}
                face={face}
                onPreviewHeight={setHeight}
                onFaceReady={setReady}
                onReveal={(answer) => {
                  setTyped(answer);
                  setSide("answer");
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
