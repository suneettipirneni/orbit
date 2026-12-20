import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import type { CustomStudyOptions } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { request } from "../../lib/api";
import { StudyFields } from "./study-fields";
import { useStudyDraft } from "./use-study-draft";

interface Props {
  /** Identifier for this study panel. */
  id: number;
  /** Name identifying this study panel. */
  name: string;
  /** Render in the surrounding flow. */
  inline: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Reports the chosen item to the owner. */
  select: (id: number) => void;
}
const load = (deckId: number, signal?: AbortSignal) =>
  request("customStudyOptions", { deckId }, signal);
interface FrameProps {
  /** Currently selected panel. */
  panel: Props;
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Whether an operation is still in progress. */
  busy?: boolean;
  /** Controls available for this item. */
  actions?: ReactNode;
}

export function Frame({ panel, children, busy, actions }: FrameProps) {
  return (
    <DetailDrawer
      title="Custom study"
      description={panel.name}
      open
      inline={panel.inline}
      closeIcon={<X />}
      returnFocus={() => document.getElementById("deck-" + panel.id)}
      onOpenChange={(open) => {
        if (!open && !busy) panel.close();
      }}
      actions={actions}
    >
      {children}
    </DetailDrawer>
  );
}
export function StudyPanel(props: Props) {
  const { source: read } = useAsyncRead(load, props.id, 0);
  const frame = (message: ReactNode) => <Frame panel={props}>{message}</Frame>;
  return (
    <Read
      source={read}
      fallback={frame(<SkeletonRows aria-label="Loading study options" rows={3} />)}
      failure={(error) => frame(<p role="alert">{error}</p>)}
    >
      {(fields) => <Loaded panel={{ ...props, name: fields.path }} source={fields} />}
    </Read>
  );
}
interface LoadedProps {
  /** Currently selected panel. */
  panel: Props;
  /** Original loaded input before local changes. */
  source: CustomStudyOptions;
}

export function Loaded({ panel, source }: LoadedProps) {
  const form = useStudyDraft(source, panel.refresh);
  const { busy, result, error, undone } = form.draft;
  const action = form.limit
    ? "Apply limit"
    : source.existingSession
      ? "Rebuild session"
      : "Create session";
  const footer = result ? (
    <>
      {result.canUndo && !undone && (
        <Button variant="outline" disabled={busy} action={() => form.undo()}>
          Undo
        </Button>
      )}
      <Button
        disabled={busy}
        onClick={() => {
          panel.close();
          if (!undone) panel.select(result.deckId);
        }}
      >
        {undone || form.limit ? "Done" : "View session"}
      </Button>
    </>
  ) : (
    <>
      <Button variant="outline" disabled={busy} onClick={panel.close}>
        Cancel
      </Button>
      <Button type="submit" form="custom-study" disabled={busy || !form.valid}>
        {busy ? "Applying…" : action}
      </Button>
    </>
  );
  return (
    <Frame panel={panel} busy={busy} actions={footer}>
      {result ? (
        <section className="study-result" role="status">
          <h3>
            {undone ? "Custom study undone" : form.limit ? "Today’s limit updated" : result.path}
          </h3>
          {!undone && (
            <p>
              {form.limit
                ? (form.draft.mode === "newLimit" ? "New card" : "Review card") +
                  " limit adjusted by " +
                  Number(form.draft.amount) +
                  "."
                : result.cards.toLocaleString() +
                  (result.cards === 1 ? " card" : " cards") +
                  " in this session."}
            </p>
          )}
        </section>
      ) : (
        <StudyFields source={source} form={form} />
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </Frame>
  );
}
