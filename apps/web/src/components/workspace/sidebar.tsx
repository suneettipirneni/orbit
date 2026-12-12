import { Button } from "@orbit/ui/button";
import { useSelectionTrack } from "@orbit/ui/hooks/use-selection-track";
import { useState } from "react";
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
import { WorkspaceFinder } from "./workspace-finder";
import { SidebarIdentity } from "./sidebar-identity";
import { SidebarLink } from "./sidebar-link";
import { DeckCover } from "@orbit/ui/components/deck-cover";
import { deckPaths } from "../../lib/deck-paths";
import { itemColor } from "../../lib/item-color";
import { ChevronDown, Play } from "lucide-react";
import { SidebarActions, collectionActions, accountActions } from "./sidebar-actions";
import type { Screen } from "./navigation";
interface SidebarProps {
  createDeck: () => void;
  studyDeck: (id: number) => void;
  mountSources: (element: HTMLDivElement | null) => void;
  pins: DeckRow[];
  decks: DeckRow[];
  searchCards: (query: string) => void;
  cardInfo?: boolean;
  selectDeck: (id: number) => void;
  screen: Screen;
  navigate: (screen: Screen) => void;
  native: (action: NativeAction) => void;
  profile: string;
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
  navigate,
}: SidebarProps) {
  const paths = pins.length ? deckPaths(decks) : undefined;
  const navigationTrack = useSelectionTrack<HTMLUListElement>(cardInfo ? undefined : screen);
  const collectionTrack = useSelectionTrack<HTMLUListElement>(screen);
  const accountTrack = useSelectionTrack<HTMLUListElement>(screen);
  const [collectionOpen, setCollectionOpen] = useState(true);
  const [finderOpen, setFinderOpen] = useState(false);
  useFinderShortcut(() => setFinderOpen(true));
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
      <SidebarRoot collapsible="icon" variant="sidebar" aria-label="Sidebar">
        <SidebarHeader className="workspace-sidebar-heading">
          <div className="workspace-identity">
            <SidebarIdentity
              profile={profile}
              switchProfile={desktop ? () => act("profiles") : undefined}
            />
          </div>
          <FinderTrigger onOpen={() => setFinderOpen(true)} />
        </SidebarHeader>
        <SidebarContent className="pb-2">
          <nav className="w-full min-w-0" aria-label="Workspace" id="workspace-nav">
            <SidebarGroup>
              <SidebarGroupLabel className="sr-only">Workspace</SidebarGroupLabel>
              <SidebarMenu ref={navigationTrack} className="selection-track">
                {(["Deck library", "Card browser", "Statistics", "Note types"] as const).map(
                  (label) => (
                    <SidebarLink
                      key={label}
                      screen={label}
                      active={!cardInfo && screen === label}
                      navigate={go}
                    />
                  ),
                )}
              </SidebarMenu>
            </SidebarGroup>
            {screen === "Card browser" && !cardInfo && (isMobile || open) && (
              <div className="w-full min-w-0" ref={mountSources} />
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
                        <DeckCover mini tone={itemColor(paths?.get(deck.id) ?? deck.name)} />
                        <span>{deck.name}</span>
                      </SidebarMenuButton>
                      {desktop && deck.new + deck.learning + deck.review > 0 && (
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
                      active={screen === label}
                      navigate={go}
                    />
                  ))}
                  <SidebarActions
                    entries={collectionActions}
                    current={screen === "Import" ? "import" : undefined}
                    native={act}
                  />
                </SidebarMenu>
              </SidebarGroup>
            )}
          </nav>
        </SidebarContent>
        {!desktop && (isMobile || open) && (
          <SidebarFooter className="@container">
            <AppearanceControl />
          </SidebarFooter>
        )}
        {desktop && (
          <SidebarFooter>
            <SidebarMenu ref={accountTrack} className="selection-track">
              <SidebarActions
                entries={accountActions}
                current={
                  screen === "Settings" ? "settings" : screen === "Sync" ? "sync" : undefined
                }
                native={act}
              />
            </SidebarMenu>
          </SidebarFooter>
        )}
      </SidebarRoot>
      <WorkspaceFinder
        open={finderOpen}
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
    </aside>
  );
}
