import { DesktopUpdate } from "./desktop-update";
import { BrowserPause } from "../sync/browser-pause";
import { ActionItem, ActionMenu } from "@orbit/ui/action-menu";
import { Button } from "@orbit/ui/button";
import { useSelectionTrack } from "@orbit/ui/hooks/use-selection-track";
import { startTransition, lazy, Suspense, useState } from "react";
import { AppearanceControl } from "../settings/appearance-control";
import { FinderTrigger } from "./finder-trigger";
import { useFinderShortcut } from "./use-finder-shortcut";
import {
  Sidebar as SidebarRoot,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuAction,
  useSidebar,
} from "@orbit/ui/components/ui/sidebar";
import type { DeckRow, NativeAction } from "@orbit/contracts";
const WorkspaceFinder = lazy(() =>
  import("./workspace-finder").then((m) => ({ default: m.WorkspaceFinder })),
);
import { WorkspaceSidebarToggle } from "./workspace-path";
import { nativeSidebar } from "../../lib/window-controls";
import { SidebarIdentity } from "./sidebar-identity";
import { SidebarLink } from "./sidebar-link";
import { DeckMark } from "../deck-library/deck-mark";
import { deckPaths } from "../../lib/deck-paths";
import { ChevronDown, FolderPlus, Play, Plus, SquarePen } from "lucide-react";
import { SidebarActions, collectionActions, accountActions } from "./sidebar-actions";
import type { Screen } from "./navigation";
interface SidebarProps {
  /** Starts deck creation. */
  createDeck: () => void;
  /** Starts a review session. */
  studyDeck: (id: number) => void;
  /** Supplies the host element for the source tree. */
  mountSources: (element: HTMLDivElement | null) => void;
  /** Pinned decks in display order. */
  pins: DeckRow[];
  /** Decks included in this sidebar. */
  decks: DeckRow[];
  /** Opens the card browser with the supplied query. */
  searchCards: (query: string) => void;
  /** Whether card details are visible. */
  cardInfo?: boolean;
  /** Selects the deck to use. */
  selectDeck: (id: number) => void;
  /** Active workspace destination. */
  screen: Screen;
  /** Target location for this operation. */
  destination: Screen;
  /** Navigates to the requested destination. */
  navigate: (screen: Screen) => void;
  /** Dispatches an action to the desktop host. */
  native: (action: NativeAction) => void;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Whether the desktop host is available. */
  desktop: boolean;
}

export function Sidebar({
  mountSources,
  createDeck,
  studyDeck,
  pins,
  decks,
  searchCards,
  cardInfo,
  selectDeck,
  native,
  profile,
  desktop,
  screen,
  destination,
  navigate,
}: SidebarProps) {
  const paths = pins.length ? deckPaths(decks) : undefined;
  const current = cardInfo && screen === destination ? undefined : destination;
  const navigationTrack = useSelectionTrack<HTMLUListElement>(current);
  const collectionTrack = useSelectionTrack<HTMLUListElement>(destination);
  const accountTrack = useSelectionTrack<HTMLUListElement>(destination);
  const [collectionOpen, setCollectionOpen] = useState(true);
  const [finderOpen, setFinderOpen] = useState(false);
  // Keep the current UI interactive until the dialog chunk is ready.
  const openFinder = () => startTransition(() => setFinderOpen(true));
  useFinderShortcut(openFinder);
  const { isMobile, open, setOpenMobile } = useSidebar();
  const dismiss = () => {
    if (isMobile) setOpenMobile(false);
  };
  function go(target: Screen) {
    dismiss();
    navigate(target);
  }
  function choose(id: number) {
    dismiss();
    selectDeck(id);
  }
  function act(action: NativeAction) {
    dismiss();
    if (action === "sync") navigate("Sync");
    else if (action === "settings") navigate("Settings");
    else native(action);
  }
  return (
    <aside aria-label="Workspace sidebar">
      <SidebarRoot
        collapsible={nativeSidebar ? "offcanvas" : "icon"}
        inert={nativeSidebar && !isMobile && !open}
        variant="sidebar"
        aria-label="Sidebar"
      >
        <SidebarHeader className="workspace-sidebar-heading gap-1.5 pb-0.5">
          <div className="workspace-identity">
            {nativeSidebar && isMobile && <WorkspaceSidebarToggle />}
            <SidebarIdentity
              profile={profile}
              switchProfile={desktop ? () => act("profiles") : undefined}
            />
            {!isMobile && open && (
              <ActionMenu label="New" icon={<Plus />}>
                <ActionItem onClick={() => act("addNote")}>
                  <SquarePen /> Add note
                </ActionItem>
                <ActionItem onClick={createDeck}>
                  <FolderPlus /> New deck
                </ActionItem>
              </ActionMenu>
            )}
          </div>
          <FinderTrigger onOpen={openFinder} />
        </SidebarHeader>
        <SidebarContent className="pb-2">
          <nav className="w-full min-w-0" aria-label="Workspace" id="workspace-nav">
            <SidebarGroup>
              {(isMobile || open) && <SidebarGroupLabel>Workspace</SidebarGroupLabel>}
              <SidebarMenu ref={navigationTrack} className="selection-track">
                {(
                  [
                    "Deck library",
                    "Card browser",
                    "Study sets",
                    "Time Machine",
                    "Statistics",
                    "Note types",
                  ] as const
                ).map((label) => (
                  <SidebarLink
                    key={label}
                    screen={label}
                    active={current === label}
                    navigate={go}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroup>
            {(isMobile || open) && (
              <div
                aria-hidden={screen !== "Card browser" || cardInfo || undefined}
                inert={screen !== "Card browser" || cardInfo}
                className="browser-source-host w-full min-w-0"
                ref={mountSources}
              />
            )}
            {!!pins.length && (
              <SidebarGroup>
                <SidebarGroupLabel>Pinned decks</SidebarGroupLabel>
                <SidebarMenu>
                  {pins.map((deck) => (
                    <SidebarMenuItem key={deck.id}>
                      <SidebarMenuButton
                        size="default"
                        tooltip={deck.name}
                        aria-label={"Open pinned deck " + deck.name}
                        onClick={() => choose(deck.id)}
                      >
                        <DeckMark name={paths?.get(deck.id) ?? deck.name} />
                        <span>{deck.name}</span>
                      </SidebarMenuButton>
                      {deck.new + deck.learning + deck.review > 0 && (
                        <SidebarMenuAction
                          showOnHover
                          type="button"
                          aria-label={"Study pinned deck " + deck.name}
                          title={"Study " + deck.name}
                          onClick={() => {
                            dismiss();
                            studyDeck(deck.id);
                          }}
                        >
                          <Play className="size-3 fill-current" />
                        </SidebarMenuAction>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            )}
            {desktop && (
              <SidebarGroup className="collection-navigation">
                {(isMobile || open) && (
                  <SidebarGroupLabel
                    render={
                      <Button
                        variant="ghost"
                        size="sm"
                        className="aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
                      />
                    }
                    aria-label="Collection links"
                    aria-expanded={collectionOpen}
                    aria-controls="collection-links"
                    onClick={() => setCollectionOpen(!collectionOpen)}
                    className="w-full justify-between hover:text-ink"
                  >
                    Collection
                    <ChevronDown
                      className={collectionOpen ? "size-3" : "size-3 -rotate-90"}
                      aria-hidden="true"
                    />
                  </SidebarGroupLabel>
                )}
                <SidebarMenu
                  ref={collectionTrack}
                  id="collection-links"
                  className={
                    !collectionOpen && (isMobile || open)
                      ? "selection-track hidden"
                      : "selection-track"
                  }
                >
                  {(["Collection media", "Collection tools", "Backups"] as const).map((label) => (
                    <SidebarLink
                      key={label}
                      screen={label}
                      active={destination === label}
                      navigate={go}
                    />
                  ))}
                  <SidebarActions
                    entries={collectionActions}
                    current={destination === "Import" ? "import" : undefined}
                    native={act}
                  />
                </SidebarMenu>
              </SidebarGroup>
            )}
          </nav>
        </SidebarContent>
        {!desktop && (isMobile || open) && (
          <SidebarFooter className="@container border-t border-line p-3">
            <BrowserPause />
            <AppearanceControl compact />
          </SidebarFooter>
        )}
        {desktop && (
          <SidebarFooter className="workspace-sidebar-footer">
            <SidebarMenu ref={accountTrack} className="selection-track">
              <DesktopUpdate />
              <SidebarActions
                entries={accountActions}
                current={
                  destination === "Settings"
                    ? "settings"
                    : destination === "Sync"
                      ? "sync"
                      : undefined
                }
                native={act}
              />
            </SidebarMenu>
          </SidebarFooter>
        )}
      </SidebarRoot>
      <Suspense fallback={null}>
        {finderOpen && (
          <WorkspaceFinder
            setOpen={setFinderOpen}
            decks={decks}
            desktop={desktop}
            navigate={go}
            addNote={() => act("addNote")}
            createDeck={() => {
              dismiss();
              createDeck();
            }}
            studyDeck={(id) => {
              dismiss();
              studyDeck(id);
            }}
            select={choose}
            search={(query) => {
              dismiss();
              searchCards(query);
            }}
          />
        )}
      </Suspense>
    </aside>
  );
}
