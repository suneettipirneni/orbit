import { EventScope, useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { lazy, useState, type ReactNode } from "react";
import type { CardBrowserProps } from "../card-browser/use-browser-results";

const CardBrowser = lazy(() =>
  import("../card-browser/card-browser").then((m) => ({ default: m.CardBrowser })),
);

interface Props extends Omit<CardBrowserProps, "discard"> {
  /** Inline editor for this visit. */
  children: ReactNode;
  /** Placement of the inline editor. */
  layout?: string;
}

// Only an untouched wide opening page can be reused across a library visit.
// The parked view must not own global shortcuts.
export function BrowserSlot({ children, layout, ...props }: Props) {
  const { active, visitId, wide, revision } = props;
  const [session, setSession] = useState(() => ({
    key: visitId,
    visitId,
    revision,
    active,
    dirty: !active,
  }));
  const ordinary =
    wide &&
    !props.initialMode &&
    props.initialQuery === undefined &&
    !props.initialSet &&
    !props.editing &&
    !props.cardInfo &&
    !props.searchesOpen;
  if (active && (!session.active || session.visitId !== visitId)) {
    const reuse = !session.active && !session.dirty && ordinary && session.revision === revision;
    setSession({ key: reuse ? session.key : visitId, visitId, active, revision, dirty: !ordinary });
  } else if (!active && session.active) {
    setSession({ ...session, active });
  } else if (!session.dirty && (!ordinary || session.revision !== revision)) {
    setSession({ ...session, dirty: true });
  }
  const discard = session.dirty
    ? undefined
    : () => setSession((s) => (s.dirty ? s : { ...s, dirty: true }));
  // Another window may change the opening columns or sort order.
  useEventListener("window", "storage", () => discard?.(), { enabled: !!discard });
  if (!active && (session.dirty || !wide || session.revision !== revision)) return null;
  return (
    <EventScope value={active}>
      <div
        className="browser-editor-workspace"
        data-editor-layout={layout}
        inert={!active}
        aria-hidden={!active || undefined}
        onPointerDownCapture={discard}
        onClick={discard}
        onKeyDown={discard}
        onScrollCapture={discard}
        onChange={discard}
      >
        <CardBrowser key={session.key} {...props} discard={discard} />
        {children}
      </div>
    </EventScope>
  );
}
