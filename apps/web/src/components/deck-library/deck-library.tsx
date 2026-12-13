import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { AsyncContent } from "../../lib/async-content";
import { FirstSession } from "@orbit/ui/components/session-card";
import { StudyFocus } from "./study-focus";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { deckQuery } from "./deck-query";
import { StudyOutlook } from "./study-outlook";
import { MetricStrip } from "./metric-strip";
import { useStatistics } from "../statistics/use-statistics";
import { OrganizePanel } from "./organization/organize-panel";
import { useDeckOrganization } from "./organization/use-deck-organization";
import { useRef } from "react";
import { LibraryHeading } from "./library-heading";
import type { DeckRow, Library, NativeAction } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { useDeckTree } from "./use-deck-tree";
import { DeckTable } from "./deck-table";
import { DeckDetails } from "./deck-details";

interface Props {
  manageFields: () => void;
  refresh: () => void;
  editFilter: (id: number) => void;
  data: Library & { desktop: boolean; fetchedAt: number };
  deck?: DeckRow;
  browseCard: (id: number) => void;
  browseDeck: (id: number) => void;
  showStatistics: (id: number) => void;
  wide: boolean;
  detailsOpen: boolean;
  error: string;
  onPin: (id: number, pinned: boolean, signal: AbortSignal) => Promise<void>;
  onCreate: () => void;
  onSelect: (id: number) => void;
  onOpenChange: (open: boolean) => void;
  native: (action: NativeAction, deckId?: number) => void;
}

export function DeckLibrary({
  data,
  deck,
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
  const tree = useDeckTree(data.decks);
  const organization = useDeckOrganization(refresh, tree.reveal);
  const returnFocus = useRef<HTMLElement | null>(null);
  const top = data.decks.filter((d) => d.parentId === null);
  const ready = (d: DeckRow) => d.new + d.learning + d.review > 0;
  const nextDeck = data.desktop && (deck && ready(deck) ? deck : top.find(ready));
  const outlook = useStatistics(7, undefined, data.fetchedAt);
  const showSession = data.desktop && !detailsOpen;
  const firstSession =
    showSession &&
    data.decks.every((item) => item.total === 0) &&
    !data.reviewed &&
    !outlook.data?.history.some((day) => day.answers.some(Boolean));
  return (
    <div className="library-workspace">
      <div className="workspace-body">
        <div className="library-column">
          <LibraryHeading
            timestamp={data.fetchedAt}
            manageFields={manageFields}
            newDeck={onCreate}
            addNote={() => native("addNote")}
          />
          <div className="content">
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
                    importCards={() => native("import")}
                  />
                ) : (
                  showSession && (
                    <StudyFocus
                      deck={nextDeck || undefined}
                      deckPath={nextDeck ? tree.paths.get(nextDeck.id) : undefined}
                      study={() => nextDeck && native("study", nextDeck.id)}
                    />
                  )
                )}
                {!firstSession && (
                  <MetricStrip history={outlook.data?.history} library={data} decks={top} />
                )}
              </div>
              <div className="study-worklist">
                <DeckTable
                  tree={tree}
                  study={data.desktop ? (id) => native("study", id) : undefined}
                  inline={wide}
                  selected={detailsOpen ? deck?.id : undefined}
                  select={(id) => {
                    organization.close();
                    returnFocus.current = document.getElementById("deck-" + id);
                    onSelect(id);
                  }}
                />
              </div>
              {(!firstSession || outlook.error) && (
                <div className="library-overview">
                  <AsyncContent
                    source={outlook.source}
                    fallback={
                      <Skeleton
                        role="status"
                        aria-label="Loading study activity"
                        className="h-36 w-full"
                      />
                    }
                  >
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
                  </AsyncContent>
                </div>
              )}
            </div>
          </div>
        </div>
        {deck && organization.editing === deck.id ? (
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
          deck && (
            <DeckDetails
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
              query={deckQuery(data.decks, deck.id)}
              revision={data.fetchedAt}
              browseCard={browseCard}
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
    </div>
  );
}
