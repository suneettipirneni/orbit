import { DeckOptions, prepareOptions } from "./presets/deck-options";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { DeleteDeckPanel } from "./deletion/delete-deck-panel";
import { PhaseBar } from "@orbit/ui/components/phase-bar";
import { DeckMark } from "./deck-mark";
import { CoverButton } from "./deck-customizer";
import { DeckCommands } from "./deck-commands";
import { useState } from "react";
import { LimitsPanel } from "./limits/limits-panel";
import { StudyPanel } from "../custom-study/study-panel";
import {
  ArrowDownToLine,
  PanelsTopLeft,
  ChevronRight,
  Pin,
  Play,
  Plus,
  Settings2,
  X,
} from "lucide-react";
import { joinDeckPath, type DeckRow, type NativeAction } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { FilterMaintenance } from "../filtered-deck/maintenance";
import { DetailDrawer } from "@orbit/ui/detail-drawer";

interface Props {
  /** Content shown for scheduled cards. */
  scheduled: React.ReactNode;
  /** Opens the customization controls. */
  customize: (trigger: HTMLElement) => void;
  /** Opens deck organization controls. */
  organize: () => void;
  /** Reports a completed deletion to the owner. */
  deleted: (path: string, ticket?: string) => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Opens the filter for the selected deck. */
  editFilter: () => void;
  /** Whether the item is pinned for quick access. */
  pinned: boolean;
  /** Handles the pin event. */
  onPin: (pinned: boolean, signal: AbortSignal) => Promise<void>;
  /** Deck in scope for this operation. */
  deck: DeckRow;
  /** Full hierarchical deck name. */
  deckPath?: string;
  /** Handles the browse event. */
  onBrowse: () => void;
  /** Handles the statistics event. */
  onStatistics: () => void;
  /** Immediate descendants of the selected deck. */
  childrenDecks: DeckRow[];
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Render in the surrounding flow. */
  inline: boolean;
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Requests a change in visibility. */
  onOpenChange: (open: boolean) => void;
  /** Handles selection of an item. */
  onSelect: (id: number) => void;
  /** Handles the action event. */
  onAction: (action: NativeAction) => void;
  /** Restores focus to the originating control. */
  returnFocus: () => HTMLElement | null;
}

export function DeckDetails({
  deck,
  deckPath,
  customize,
  pinned,
  onPin,
  onBrowse,
  organize,
  deleted,
  refresh,
  editFilter,
  onStatistics,
  childrenDecks,
  scheduled,
  desktop,
  inline,
  open,
  onOpenChange,
  onSelect,
  onAction,
  returnFocus,
}: Props) {
  const path = deckPath ?? deck.name;
  const [panel, setPanel] = useState<
    "study" | "limits" | "delete" | ReturnType<typeof prepareOptions>
  >();
  function closePanel(trigger: string) {
    setPanel(undefined);
    onSelect(deck.id);
    requestAnimationFrame(() => document.getElementById(trigger)?.focus());
  }
  if (panel === "delete")
    return (
      <DeleteDeckPanel
        deckId={deck.id}
        name={deck.name}
        inline={inline}
        close={() => closePanel("open-delete-deck")}
        deleted={(path, ticket) => {
          setPanel(undefined);
          deleted(path, ticket);
        }}
      />
    );
  if (panel === "limits")
    return (
      <LimitsPanel
        deckId={deck.id}
        name={deck.name}
        inline={inline}
        refresh={refresh}
        close={() => closePanel("open-daily-limits")}
      />
    );
  if (panel === "study")
    return (
      <StudyPanel
        id={deck.id}
        name={deck.name}
        inline={inline}
        refresh={refresh}
        select={onSelect}
        close={() => closePanel("open-custom-study")}
      />
    );
  const available = deck.new + deck.learning + deck.review;
  const description = [
    deck.total + (deck.total === 1 ? " card" : " cards"),
    childrenDecks.length
      ? childrenDecks.length + (childrenDecks.length === 1 ? " subdeck" : " subdecks")
      : null,
    deck.filtered ? "Filtered deck" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const content = (
    <>
      <section className="deck-session">
        <header>
          <h3>Available today</h3>
          <strong>{available}</strong>
        </header>
        {available > 0 && <PhaseBar counts={deck} />}
        <dl className="deck-counts">
          {(["new", "learning", "review"] as const).map((key) => (
            <div key={key} className={key}>
              <dt>
                <i data-phase={key} aria-hidden="true" />
                {key}
              </dt>
              <dd>
                <span>{deck[key]}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {deck.filtered && (
        <FilterMaintenance key={deck.id} id={deck.id} total={deck.total} refresh={refresh} />
      )}
      {open && scheduled}
      <DeckCommands
        customize={customize}
        options={deck.filtered ? undefined : () => setPanel(prepareOptions(deck.id))}
        browse={deck.filtered || (desktop && !deck.total) ? onBrowse : undefined}
        remove={() => {
          onSelect(deck.id);
          setPanel("delete");
        }}
        organize={organize}
        statistics={onStatistics}
        dailyLimits={
          deck.filtered
            ? undefined
            : () => {
                onSelect(deck.id);
                setPanel("limits");
              }
        }
        customStudy={
          deck.filtered
            ? undefined
            : () => {
                onSelect(deck.id);
                setPanel("study");
              }
        }
      />
      {childrenDecks.length > 0 && (
        <section className="session">
          <h3>Subdecks</h3>
          {childrenDecks.map((child) => (
            <Button
              variant="ghost"
              type="button"
              className="subdeck"
              key={child.id}
              onClick={() => onSelect(child.id)}
            >
              <DeckMark name={joinDeckPath(path, child.name)} />
              {child.name}
              <span className="subdeck-count" aria-label={child.total + " cards"}>
                {child.total}
              </span>
              <ChevronRight />
            </Button>
          ))}
        </section>
      )}
    </>
  );
  return (
    <>
      <DeckOptions
        deckId={deck.id}
        name={deck.name}
        options={panel}
        close={() => closePanel("open-deck-options")}
        refresh={refresh}
      />
      <DetailDrawer
        inline={inline}
        identity={<CoverButton path={path} customize={customize} />}
        title={deck.name}
        description={description}
        open={open && (inline || !panel)}
        onOpenChange={onOpenChange}
        returnFocus={returnFocus}
        accessory={
          <Toggle
            size="sm"
            type="button"
            aria-label={pinned ? "Unpin deck" : "Pin deck"}
            title={pinned ? "Unpin deck" : "Pin deck"}
            pressed={pinned}
            changeAction={onPin}
          >
            <Pin />
          </Toggle>
        }
        closeIcon={<X />}
        actions={
          deck.filtered ? (
            <>
              <Button
                data-study=""
                disabled={!deck.total || !available}
                action={() => onAction("study")}
              >
                <Play /> Study deck
              </Button>
              <Button variant="outline" onClick={editFilter}>
                <Settings2 />
                Edit filter
              </Button>
            </>
          ) : desktop || deck.total ? (
            <>
              <Button
                data-study={deck.total ? "" : undefined}
                disabled={deck.total > 0 && available === 0}
                action={() => onAction(deck.total ? "study" : "addNote")}
              >
                {deck.total ? <Play /> : <Plus />}
                {deck.total ? "Study deck" : "Add first note"}
              </Button>
              <Button variant="outline" onClick={deck.total ? onBrowse : () => onAction("import")}>
                {deck.total ? <PanelsTopLeft /> : <ArrowDownToLine />}
                {deck.total ? "Browse cards" : "Import cards"}
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => onAction("addNote")}>Add first note</Button>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </>
          )
        }
      >
        {content}
      </DetailDrawer>
    </>
  );
}
