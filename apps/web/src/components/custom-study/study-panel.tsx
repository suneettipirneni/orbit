import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import type { CustomStudyOptions } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { StudyFields } from "./study-fields";
import { useStudyDraft } from "./use-study-draft";

interface Props {
  id: number;
  name: string;
  inline: boolean;
  close: () => void;
  refresh: () => void;
  select: (id: number) => void;
}
const load = (deckId: number, signal?: AbortSignal) =>
  request("customStudyOptions", { deckId }, signal);
function Frame({
  panel,
  children,
  busy,
  actions,
}: {
  panel: Props;
  children: ReactNode;
  busy?: boolean;
  actions?: ReactNode;
}) {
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
  const { source: read } = useBrowserDetails(load, props.id, 0);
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
function Loaded({ panel, source }: { panel: Props; source: CustomStudyOptions }) {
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
