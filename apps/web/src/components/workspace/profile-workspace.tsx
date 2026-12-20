import { Skeleton, SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { SidebarProvider, SidebarInset } from "@orbit/ui/components/ui/sidebar";
import { TooltipProvider } from "@orbit/ui/components/ui/tooltip";
import { WorkspaceLocation, WorkspaceSidebarToggle } from "./workspace-path";
import { nativeSidebar } from "../../lib/window-controls";
import { PatchInbox } from "../study-sets/patch-inbox";
import { useOutlook } from "../statistics/use-statistics";
import { DesktopPrompts } from "./desktop-prompts";
import { ProfileManager } from "../settings/profile-manager";
import { Activity, Suspense, useState, type CSSProperties } from "react";
import type { ExportSelection, NativeAction } from "@orbit/contracts";
import { request } from "../../lib/api";
import { deckQuery } from "../deck-library/deck-query";
import { useImportFile } from "../text-import/use-import-file";
import { DeckLibrary } from "../deck-library/deck-library";
import { NewDeck } from "../deck-library/new-deck";
import { Sidebar } from "./sidebar";
import type { useLibrary } from "./use-library";
import { useWorkspaceEvents } from "./use-workspace-events";
import type { useWebStudy } from "../study-review/use-web-study";
import { NoteEditor, ExportDialog, FieldManager } from "./workspace-screens";
import { useWorkspaceNavigation } from "./use-workspace-navigation";
import { ActiveScreen } from "./active-screen";

export function StatisticsLoading() {
  return (
    <div className="content statistics" role="status" aria-label="Loading statistics">
      <Skeleton className="my-3 h-6 w-32" />
      <div className="stat-filters" aria-hidden="true">
        <Skeleton className="h-8 w-full max-w-56" />
        <Skeleton className="h-8 w-full max-w-48" />
      </div>
      <div className="grid gap-4 @min-[900px]:grid-cols-[minmax(0,1fr)_268px]" aria-hidden="true">
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </div>
      <Skeleton className="mt-5 h-64" />
    </div>
  );
}

type Library = ReturnType<typeof useLibrary>;
interface ProfileWorkspaceProps extends Library {
  /** Snapshot used to render the profile workspace. */
  data: NonNullable<Library["data"]>;
  /** Starts a review session for the selected deck. */
  startStudy: ReturnType<typeof useWebStudy>["start"];
}

export function ProfileWorkspace({
  startStudy,
  data,
  error,
  refresh,
  pin,
  toggleRail,
  setError,
}: ProfileWorkspaceProps) {
  const workspace = useWorkspaceNavigation(data.fetchedAt, setError);
  const {
    navigation,
    dispatch,
    destination,
    navigating,
    editor,
    inlineEditor,
    setEditor,
    closeEditor,
  } = workspace;
  const { screen, selected, wide, detailsOpen, creating, managingFields, cardInfo } = navigation;
  const [sourceHost, setSourceHost] = useState<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState<{ profile: string; selection?: ExportSelection }>();
  const pinned = new Set(data.pinnedDecks);
  const deck = data.decks.find((d) => d.id === selected) || data.decks[0];
  const files = useImportFile(() => dispatch({ type: "navigate", screen: "Import" }), setError);
  const outlook = useOutlook(screen === "Deck library", data.outlookRevision ?? data.fetchedAt);
  const libraryDetails =
    screen === "Deck library"
      ? detailsOpen && (wide || editor === undefined)
      : wide && selected !== undefined;
  function native(action: NativeAction, requestedDeck?: number) {
    const deckId = requestedDeck ?? (screen === "Deck library" ? deck?.id : undefined);
    if (action === "study" && !data.desktop && deckId !== undefined) {
      return startStudy(deckId);
    }
    if (action === "import") {
      files.chooseFile();
      return;
    }
    if (action === "export") {
      setExporting({ profile: data.profile });
      return;
    }
    if (action === "addNote") {
      if (editor === undefined) setEditor("new");
      return;
    }
    return request("native", {
      action,
      deckId,
    }).catch((e: Error) => setError(e.message));
  }
  useWorkspaceEvents(
    dispatch,
    native,
    screen === "Deck library" && !!deck && deck.new + deck.learning + deck.review > 0,
  );
  return (
    <TooltipProvider>
      <SidebarProvider
        style={{ "--sidebar-width": "13.5rem" } as CSSProperties}
        open={!data.sidebarCollapsed}
        onOpenChange={(open) => {
          if (open === data.sidebarCollapsed) toggleRail();
        }}
        className={data.sidebarCollapsed ? "workspace rail" : "workspace"}
      >
        <Sidebar
          createDeck={() => dispatch({ type: "create", open: true })}
          studyDeck={(id) => native("study", id)}
          mountSources={setSourceHost}
          cardInfo={cardInfo}
          screen={screen}
          destination={destination}
          navigate={(screen) => dispatch({ type: "navigate", screen })}
          desktop={data.desktop}
          decks={data.decks}
          searchCards={(cardQuery) =>
            dispatch({ type: "navigate", screen: "Card browser", cardQuery })
          }
          pins={data.decks.filter((d) => pinned.has(d.id))}
          selectDeck={(id) => {
            dispatch({ type: "navigate", screen: "Deck library" });
            dispatch({ type: "selectDeck", id });
          }}
          profile={data.profile}
          native={native}
        />
        <SidebarInset className="canvas min-w-0" aria-busy={navigating || undefined}>
          <WorkspaceLocation
            value={{
              profile: data.profile,
              error: screen === "Deck library" ? undefined : error,
              home: () => dispatch({ type: "navigate", screen: "Deck library" }),
            }}
          >
            <Suspense
              fallback={
                screen === "Statistics" ? (
                  <StatisticsLoading />
                ) : (
                  <SkeletonRows aria-label={"Opening " + screen} rows={6} className="gap-6 p-5" />
                )
              }
            >
              <ActiveScreen
                workspace={workspace}
                files={files}
                data={data}
                refresh={refresh}
                toggleRail={toggleRail}
                native={native}
                sourceHost={sourceHost}
                onExport={(selection) => setExporting({ profile: data.profile, selection })}
              />
              <Activity mode={wide || screen === "Deck library" ? "visible" : "hidden"}>
                <DeckLibrary
                  outlook={outlook}
                  key={data.profile}
                  manageFields={() => dispatch({ type: "fields", open: true })}
                  refresh={refresh}
                  editFilter={(id) => dispatch({ type: "builder", id })}
                  onPin={pin}
                  data={data}
                  deck={deck}
                  active={screen === "Deck library"}
                  showStatistics={(id) => {
                    dispatch({ type: "selectDeck", id });
                    dispatch({ type: "navigate", screen: "Statistics" }, id);
                  }}
                  browseCard={(id) =>
                    dispatch({ type: "navigate", screen: "Card browser", cardQuery: "cid:" + id })
                  }
                  browseDeck={(id) =>
                    dispatch({
                      type: "navigate",
                      screen: "Card browser",
                      browserMode: "cards",
                      cardQuery: id === undefined ? "" : deckQuery(data.decks, id),
                    })
                  }
                  wide={wide}
                  detailsOpen={libraryDetails}
                  error={error}
                  onCreate={() => dispatch({ type: "create", open: true })}
                  onSelect={(id) => dispatch({ type: "selectDeck", id })}
                  onOpenChange={(open) => dispatch({ type: "details", open })}
                  native={native}
                />
              </Activity>
            </Suspense>
          </WorkspaceLocation>
        </SidebarInset>
        {/* Electron applies no-drag exclusions after the drag regions they overlap. */}
        {nativeSidebar && <WorkspaceSidebarToggle />}
        <Suspense fallback={null}>
          {editor !== undefined && !inlineEditor && (
            <NoteEditor
              key={JSON.stringify(editor)}
              target={editor === "new" ? undefined : editor}
              deckId={screen === "Deck library" ? deck?.id : undefined}
              close={closeEditor}
              saved={closeEditor}
            />
          )}
          {exporting && exporting.profile === data.profile && data.desktop && (
            <ExportDialog
              profile={data.profile}
              decks={data.decks}
              selected={screen === "Deck library" ? deck?.id : undefined}
              selection={exporting.selection}
              close={() => setExporting(undefined)}
            />
          )}
          {managingFields && (
            <FieldManager
              key={data.profile}
              profile={data.profile}
              close={() => dispatch({ type: "fields", open: false })}
              saved={() => {
                dispatch({ type: "fields", open: false });
              }}
            />
          )}
        </Suspense>
        {creating && (
          <NewDeck
            filtered={() => dispatch({ type: "builder" })}
            close={() => dispatch({ type: "create", open: false })}
            created={(id) => {
              dispatch({ type: "created", id });
            }}
          />
        )}
        {data.desktop && <PatchInbox key={data.profile} refresh={refresh} />}
        {data.desktop && <DesktopPrompts />}
        {data.desktop && <ProfileManager />}
      </SidebarProvider>
    </TooltipProvider>
  );
}
