import { AttachmentHistory } from "../sync/attachment-history";
import { AccessNotice } from "../sync/access-notice";
import { ConflictNotice } from "../sync/conflict-dialog";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Resolve } from "../../lib/async-content";
import { FirstSession } from "@orbit/ui/components/session-card";
import { CollectionFocus, StudyFocus } from "./study-focus";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { deckQuery } from "./deck-query";
import { StudyOutlook } from "./study-outlook";
import { MetricStrip } from "./metric-strip";
import type { useOutlook } from "../statistics/use-statistics";
import { OrganizePanel } from "./organization/organize-panel";
import { useDeckOrganization } from "./organization/use-deck-organization";
import { startTransition, lazy, useEffect, Activity, Suspense, useRef, useState } from "react";
const DeckCustomizer = lazy(() =>
  import("./deck-customizer").then((m) => ({ default: m.DeckCustomizer })),
);
import { LibraryHeading } from "./library-heading";
import type { DeckRow, Library, NativeAction } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { useDeckTree } from "./use-deck-tree";
import { DeckTable } from "./deck-table";
import { ScheduledCards, useScheduledCards } from "./scheduled-cards";
import { DeckDetails } from "./deck-details";

interface Props {
  /** Opens the field manager. */
  manageFields: () => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Opens the filter for the selected deck. */
  editFilter: (id: number) => void;
  /** Snapshot used to render the deck library. */
  data: Library & { desktop: boolean; fetchedAt: number };
  /** Deck in scope for this operation. */
  deck?: DeckRow;
  /** Whether this view currently owns interaction. */
  active: boolean;
  /** Forecast and controls for upcoming reviews. */
  outlook: ReturnType<typeof useOutlook>;
  /** Opens the matching cards in the browser. */
  browseCard: (id: number) => void;
  /** Opens the matching cards in the browser. */
  browseDeck: (id?: number) => void;
  /** Opens the statistics view. */
  showStatistics: (id: number) => void;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the details panel is visible. */
  detailsOpen: boolean;
  /** Failure to report for the current operation. */
  error: string;
  /** Handles the pin event. */
  onPin: (id: number, pinned: boolean, signal: AbortSignal) => Promise<void>;
  /** Handles the create event. */
  onCreate: () => void;
  /** Handles selection of an item. */
  onSelect: (id: number) => void;
  /** Requests a change in visibility. */
  onOpenChange: (open: boolean) => void;
  /** Dispatches an action to the desktop host. */
  native: (action: NativeAction, deckId?: number) => void;
}

// No scheduler state or card data is read before Study. Prepare only when
// the foreground library has work available and Chromium has painted it.
function useIdleReviewer(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !window.requestIdleCallback) return;
    let idle: number | undefined;
    let dwell: number | undefined;
    function release() {
      window.clearTimeout(dwell);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.dispatchEvent(new Event("orbit:discard-review"));
    }
    function prepare() {
      // A short visit while navigating between screens shouldn't start and
      // tear down a Chromium process. Hover, focus and click bypass this.
      window.clearTimeout(dwell);
      dwell = window.setTimeout(() => {
        idle = window.requestIdleCallback(() => {
          if (document.hasFocus()) window.dispatchEvent(new Event("orbit:prepare-review"));
        });
      }, 500);
    }
    if (document.hasFocus()) prepare();
    window.addEventListener("focus", prepare);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("focus", prepare);
      window.removeEventListener("blur", release);
      release();
    };
  }, [enabled]);
}

export function DeckLibrary({
  data,
  deck,
  active,
  outlook,
  manageFields,
  browseDeck,
  browseCard,
  refresh,
  editFilter,
  showStatistics,
  wide,
  detailsOpen,
  error,
  onCreate,
  onPin,
  onSelect,
  onOpenChange,
  native,
}: Props) {
  const [editingCover, setEditingCover] = useState<{ id: number; trigger: HTMLElement }>();
  function customize(id: number, trigger: HTMLElement) {
    startTransition(() => setEditingCover({ id, trigger }));
  }
  const tree = useDeckTree(data.decks);
  const organization = useDeckOrganization(refresh, tree.reveal);
  const returnFocus = useRef<HTMLElement | null>(null);
  const top = data.decks.filter((d) => d.parentId === null);
  const ready = (d: DeckRow) => d.new + d.learning + d.review > 0;
  const nextDeck = deck && ready(deck) ? deck : top.find(ready);
  useIdleReviewer(data.desktop && active && !!nextDeck);
  const scheduled = useScheduledCards(
    deck ? deckQuery(data.decks, deck.id) : "",
    data.fetchedAt,
    !!deck && active && detailsOpen && organization.editing !== deck.id,
  );
  const showSession = !detailsOpen;
  const firstSession =
    showSession &&
    data.decks.every((item) => item.total === 0) &&
    !data.reviewed &&
    !outlook.data?.history.some((day) => day.answers.some(Boolean));
  return (
    <div className="library-workspace" aria-hidden={!active || undefined}>
      <div className="workspace-body">
        <div className="library-column">
          <div className="content">
            <LibraryHeading
              timestamp={data.fetchedAt}
              manageFields={manageFields}
              newDeck={onCreate}
              addNote={() => native("addNote")}
            />
            <Activity mode={active ? "visible" : "hidden"}>
              <AccessNotice />
              <ConflictNotice />
              {!data.desktop && <AttachmentHistory />}
            </Activity>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {organization.result && (
              <div className="deck-change-notice">
                <span role="status">{organization.result.message}</span>
                {organization.result.ticket && (
                  <Button
                    variant="outline"
                    disabled={organization.busy}
                    action={() => organization.undo()}
                  >
                    Undo
                  </Button>
                )}
                {organization.error && <span role="alert">{organization.error}</span>}
              </div>
            )}
            <div className="library-plan">
              <div className="library-today">
                {firstSession ? (
                  <FirstSession
                    create={() => native("addNote")}
                    importCards={data.desktop ? () => native("import") : undefined}
                  />
                ) : (
                  showSession &&
                  (data.desktop ? (
                    <StudyFocus
                      customize={customize}
                      deck={nextDeck || undefined}
                      browse={browseDeck}
                      deckPath={nextDeck ? tree.paths.get(nextDeck.id) : undefined}
                      study={() => nextDeck && native("study", nextDeck.id)}
                    />
                  ) : (
                    <CollectionFocus
                      next={
                        nextDeck && {
                          name: tree.paths.get(nextDeck.id) ?? nextDeck.name,
                          study: () => native("study", nextDeck.id),
                        }
                      }
                      roots={top}
                      deckCount={data.decks.length}
                      browse={() => browseDeck()}
                    />
                  ))
                )}
                {!firstSession && (
                  <MetricStrip history={outlook.data?.history} library={data} decks={top} />
                )}
              </div>
              <div className="study-worklist">
                <DeckTable
                  active={active}
                  tree={tree}
                  action={data.desktop ? "study" : "browse"}
                  open={data.desktop ? (id) => native("study", id) : browseDeck}
                  inline={wide}
                  selected={detailsOpen ? deck?.id : undefined}
                  select={(id) => {
                    organization.close();
                    returnFocus.current = document.getElementById("deck-" + id);
                    onSelect(id);
                  }}
                />
              </div>
              {(!data.desktop || !firstSession || outlook.error) && (
                <div className="library-overview">
                  {/* Keep the chart reveal local. A document view transition
                      here can restore the old controlled search value over a
                      keystroke entered while the browser captures the page. */}
                  <Suspense
                    fallback={
                      <Skeleton
                        role="status"
                        aria-label="Loading study activity"
                        className="h-36 w-full"
                      />
                    }
                  >
                    <Resolve source={outlook.source}>
                      {({ data, error }) => (
                        <StudyOutlook
                          decks={top}
                          data={data}
                          error={error}
                          select={(id) => {
                            organization.close();
                            returnFocus.current = document.getElementById("deck-" + id);
                            onSelect(id);
                          }}
                        />
                      )}
                    </Resolve>
                  </Suspense>
                </div>
              )}
            </div>
          </div>
        </div>
        {active && deck && organization.editing === deck.id ? (
          <OrganizePanel
            key={deck.id}
            deckId={deck.id}
            decks={data.decks}
            wide={wide}
            close={() => {
              organization.close();
              onSelect(deck.id);
              requestAnimationFrame(() => document.getElementById("open-organize-deck")?.focus());
            }}
            saved={(path, originalPath, ticket) => {
              organization.saved(path, originalPath, ticket);
              onOpenChange(wide);
            }}
          />
        ) : (
          active &&
          deck && (
            <DeckDetails
              customize={(trigger) => customize(deck.id, trigger)}
              key={deck.id}
              deleted={(path, ticket) => {
                organization.deleted(path, deck.id === 1, ticket);
                onOpenChange(wide);
              }}
              organize={() => {
                onSelect(deck.id);
                organization.open(deck.id);
              }}
              refresh={refresh}
              editFilter={() => editFilter(deck.id)}
              inline={wide}
              pinned={data.pinnedDecks.includes(deck.id)}
              onPin={(next, signal) => onPin(deck.id, next, signal)}
              deck={deck}
              deckPath={tree.paths.get(deck.id)}
              scheduled={<ScheduledCards source={scheduled} open={browseCard} />}
              childrenDecks={data.decks.filter((d) => d.parentId === deck.id)}
              desktop={data.desktop}
              open={detailsOpen}
              onOpenChange={(open) => {
                onOpenChange(open);
                if (wide && !open)
                  (returnFocus.current || document.getElementById("deck-" + deck.id))?.focus();
              }}
              onSelect={onSelect}
              onAction={native}
              onStatistics={() => showStatistics(deck.id)}
              onBrowse={() => browseDeck(deck.id)}
              returnFocus={() => returnFocus.current}
            />
          )
        )}
      </div>
      <Suspense fallback={null}>
        {active && editingCover && tree.paths.has(editingCover.id) && (
          <DeckCustomizer
            deckId={editingCover.id}
            path={tree.paths.get(editingCover.id)!}
            trigger={editingCover.trigger}
            close={() => setEditingCover(undefined)}
            refresh={refresh}
          />
        )}
      </Suspense>
    </div>
  );
}
