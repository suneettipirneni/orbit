import { useImperativeHandle, type Ref, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AnkiCard,
  prepareInlineFrame,
  type AnkiCardHandle,
  type CardSide,
  type RenderedFace,
} from "@orbit/anki.js/react";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { type prepareFace, usePreviewFace } from "./use-preview-face";

interface Props {
  /** Release the sandbox while keeping the toolbar measured. */
  paused?: boolean;
  /** Keep template and answer state local to this visit. */
  visitId?: number;
  /** Starting value before any local edits. */
  initial?: ReturnType<typeof prepareFace>;
  /** Identifier of the card in the collection. */
  cardId: number;
  /** Version used to detect changes to the inline card preview. */
  revision: number;
  /** Alternative view available alongside the preview. */
  alternate: "Fields" | "Text";
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function InlineCardPreview(props: Props) {
  // Never carry typed input, template scripts or a previous face across edits.
  return <Preview key={props.cardId + ":" + props.revision} {...props} />;
}

function useInlineFrame(frame: string | undefined | false) {
  useEffect(() => {
    if (frame) return prepareInlineFrame(frame);
  }, [frame]);
}

type Side = CardSide | "text";
export function Preview(props: Props) {
  const [side, setSide] = useState<Side>("question");
  const change = useRef<(next: Side) => void>(null);
  if (props.paused && side !== "question") setSide("question");
  return (
    <div className="inline-card-preview min-w-0">
      <ViewSwitch
        label="Card preview"
        value={side}
        options={[
          { value: "question", label: "Front" },
          { value: "answer", label: "Back" },
          { value: "text", label: props.alternate },
        ]}
        onChange={(next: Side) => change.current?.(next)}
        className="mx-auto mb-2"
      />
      {!props.paused && (
        <PreviewBody
          key={props.visitId}
          {...props}
          side={side}
          setSide={setSide}
          changeRef={change}
        />
      )}
    </div>
  );
}

interface BodyProps extends Props {
  /** Visible face in the toolbar. */
  side: Side;
  /** Publish a face change, including reveals initiated inside the card. */
  setSide: (side: Side) => void;
  /** The frame decides whether revealing requires the current typed answer. */
  changeRef: Ref<(next: Side) => void>;
}

function PreviewBody({ cardId, children, initial, side, setSide, changeRef }: BodyProps) {
  const card = useRef<AnkiCardHandle>(null);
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
  useInlineFrame(frame);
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

  useImperativeHandle(changeRef, () => change);
  return (
    <>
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
    </>
  );
}
