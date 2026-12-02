import { useState } from "react";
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
  useSidebar,
} from "@orbit/ui/components/ui/sidebar";
import type { DeckRow, NativeAction } from "@orbit/contracts";
import { WorkspaceFinder } from "./workspace-finder";
import { SidebarIdentity } from "./sidebar-identity";
import { SidebarLink } from "./sidebar-link";
import { DeckMark } from "../deck-library/deck-mark";
import { SidebarActions, collectionActions, accountActions } from "./sidebar-actions";
import type { Screen } from "./navigation";
interface SidebarProps {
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
              <SidebarGroupLabel>Workspace</SidebarGroupLabel>
              <SidebarMenu>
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
                        <DeckMark name={deck.name} />
                        <span>{deck.name}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            )}
            {desktop && (
              <SidebarGroup>
                <SidebarGroupLabel>Collection</SidebarGroupLabel>
                <SidebarMenu>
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
                    current={
                      screen === "Import" ? "import" : screen === "Sync" ? "sync" : undefined
                    }
                    native={act}
                  />
                </SidebarMenu>
              </SidebarGroup>
            )}
          </nav>
        </SidebarContent>
        {desktop && (
          <SidebarFooter className="border-t">
            <SidebarMenu>
              <SidebarActions
                entries={accountActions}
                current={screen === "Settings" ? "settings" : undefined}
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
        select={choose}
        search={(query) => {
          dismiss();
          searchCards(query);
        }}
      />
    </aside>
  );
}
