import { PublishReviewHandoff } from "../sync/review-handoff";
import { Skeleton, SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useReportNavigation, useOutlook } from "../statistics/use-statistics";

import { useBrowserCache } from "../card-browser/browser-cache";
import type { EditorNavigation } from "../note-editor/use-editor-navigation";
import { EditorLayoutSelect, useEditorLayout } from "../card-browser/editor-layout";
import { SidebarProvider, SidebarInset } from "@orbit/ui/components/ui/sidebar";
import { TooltipProvider } from "@orbit/ui/components/ui/tooltip";
import { WorkspaceLocation, WorkspaceSidebarToggle } from "./workspace-path";
import { nativeSidebar } from "../../lib/window-controls";
import { PatchInbox } from "../study-sets/patch-inbox";
import { DesktopPrompts } from "./desktop-prompts";
import { ProfileManager } from "../settings/profile-manager";
import { DesktopExit } from "./desktop-exit";
import {
  useEffect,
  Activity,
  useTransition,
  useOptimistic,
  lazy,
  Suspense,
  useReducer,
  useSyncExternalStore,
  useState,
  useRef,
  type CSSProperties,
} from "react";
import type { ExportSelection, NativeAction } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import type { LibraryQuery } from "./library-query";
import { request } from "../../lib/api";
import { deckQuery } from "../deck-library/deck-query";
import { useImportFile } from "../text-import/use-import-file";
import { DeckCovers } from "../deck-library/deck-mark";
import { DeckLibrary } from "../deck-library/deck-library";
import { NewDeck } from "../deck-library/new-deck";
import { Sidebar } from "./sidebar";
import { useLibrary } from "./use-library";
import { navigate, initialNavigation, type NavigationAction } from "./navigation";
import { useWorkspaceEvents } from "./use-workspace-events";
import { useWebStudy } from "../study-review/use-web-study";
import { useWorkspaceEditor } from "./use-workspace-editor";

const CardBrowser = lazy(() =>
  import("../card-browser/card-browser").then((m) => ({ default: m.CardBrowser })),
);
const FilteredBuilder = lazy(() =>
  import("../filtered-deck/builder").then((m) => ({ default: m.FilteredBuilder })),
);
const TimeMachine = lazy(() => import("../time-machine/time-machine"));
const StudySetLibrary = lazy(() => import("../study-sets/study-set-library"));
const Statistics = lazy(() =>
  import("../statistics/statistics").then((m) => ({ default: m.Statistics })),
);
const TypeLibrary = lazy(() =>
  import("../type-library/type-library").then((m) => ({ default: m.TypeLibrary })),
);
const MediaLibrary = lazy(() =>
  import("../media-library/media-library").then((m) => ({ default: m.MediaLibrary })),
);
const SettingsScreen = lazy(() =>
  import("../settings/settings-screen").then((m) => ({ default: m.SettingsScreen })),
);
const SyncScreen = lazy(() =>
  import("../sync/sync-screen").then((m) => ({ default: m.SyncScreen })),
);
const CollectionTools = lazy(() =>
  import("../collection-tools/collection-tools").then((m) => ({ default: m.CollectionTools })),
);
const BackupManager = lazy(() =>
  import("../backups/backup-manager").then((m) => ({ default: m.BackupManager })),
);
const TextImport = lazy(() =>
  import("../text-import/text-import").then((m) => ({ default: m.TextImport })),
);
const InlineNoteEditor = lazy(() =>
  import("../note-editor/inline-note-editor").then((m) => ({ default: m.InlineNoteEditor })),
);
const NoteEditor = lazy(() =>
  import("../note-editor/note-editor").then((m) => ({ default: m.NoteEditor })),
);
const ExportDialog = lazy(() =>
  import("../export/export-dialog").then((m) => ({ default: m.ExportDialog })),
);
const FieldManager = lazy(() =>
  import("../field-manager/field-manager").then((m) => ({ default: m.FieldManager })),
);

function StatisticsLoading() {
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

function CollectionLoading() {
  return (
    <main
      role="status"
      aria-label="Opening collection"
      className="flex h-dvh overflow-hidden bg-surface"
    >
      <aside aria-hidden="true" className="hidden w-56 shrink-0 border-r bg-chrome pt-12 sm:block">
        <SkeletonRows rows={6} className="gap-5" />
      </aside>
      <div className="min-w-0 flex-1 space-y-6 px-5 pt-14">
        <Skeleton className="h-6 w-36" />
        <div className="flex gap-4">
          <Skeleton className="h-16 flex-1" />
          <Skeleton className="h-16 flex-1" />
          <Skeleton className="h-16 flex-1" />
        </div>
        <SkeletonRows rows={6} className="gap-6 border-t px-0" />
      </div>
    </main>
  );
}

export function Workspace({ initial }: { initial: LibraryQuery }) {
  // Show progress immediately on a slow open. Subscribe to the first local
  // snapshot so a fast one can paint without waiting for a Suspense retry.
  // The query also publishes a value on failure to mount the Retry screen.
  const ready = useSyncExternalStore(initial.subscribe, () => initial.hasValue);
  return (
    <>
      <DesktopExit />
      {window.orbitQuit && <PublishReviewHandoff />}
      <Suspense fallback={<CollectionLoading />}>
        {ready ? <OpenWorkspace initial={initial} /> : <CollectionLoading />}
      </Suspense>
    </>
  );
}

function OpenWorkspace({ initial }: { initial: LibraryQuery }) {
  const library = useLibrary(initial);
  const review = useWebStudy(library.setError);
  useEffect(() => {
    performance.mark("orbit:library-ready");
    window.dispatchEvent(new Event("orbit:content"));
  }, []);
  if (!library.data)
    return (
      <main className="loading">
        {library.error}
        <Button action={library.refresh}>Retry</Button>
      </main>
    );
  return (
    <DeckCovers entries={library.data.deckCovers}>
      <Activity mode={review.screen ? "hidden" : "visible"}>
        <ProfileWorkspace
          key={library.data.profile}
          {...library}
          data={library.data}
          startStudy={review.start}
        />
      </Activity>
      {review.screen}
    </DeckCovers>
  );
}

type Library = ReturnType<typeof useLibrary>;
function ProfileWorkspace({
  startStudy,
  data,
  error,
  refresh,
  pin,
  toggleRail,
  setError,
}: Library & {
  data: NonNullable<Library["data"]>;
  startStudy: ReturnType<typeof useWebStudy>["start"];
}) {
  const [
    {
      screen,
      selected,
      filteredDeckId,
      mediaReport,
      cardQuery,
      studySet,
      historySetId,
      browserMode,
      browserVisit,
      wide,
      detailsOpen,
      creating,
      managingFields,
      cardInfo,
      searchesOpen,
    },
    dispatchNavigation,
  ] = useReducer(navigate, undefined, initialNavigation);
  const browserCache = useBrowserCache(data.fetchedAt);
  // Paired owners can distinguish text-only changes from schedule edits.
  const outlook = useOutlook(screen === "Deck library", data.outlookRevision ?? data.fetchedAt);
  const reports = useReportNavigation(screen === "Statistics", data.fetchedAt);
  const [destination, selectDestination] = useOptimistic(screen);
  const [navigating, startNavigation] = useTransition();
  const [sourceHost, setSourceHost] = useState<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState<{ profile: string; selection?: ExportSelection }>();
  const { editor, setEditor: openEditor, close: closeEditor } = useWorkspaceEditor(setError);
  const editorNavigation = useRef<EditorNavigation>(null);
  const editorLayout = useEditorLayout();
  const inlineEditor =
    screen === "Card browser" &&
    editorLayout.layout !== "dialog" &&
    editor !== undefined &&
    editor !== "new" &&
    !("copy" in editor);
  function leaveEditor(next: () => void) {
    if (editorNavigation.current) editorNavigation.current.leave(next);
    else next();
  }
  function setEditor(target: Parameters<typeof openEditor>[0], selected?: () => void) {
    if (JSON.stringify(target) === JSON.stringify(editor)) return;
    leaveEditor(() => {
      openEditor(target);
      selected?.();
    });
  }
  function dispatch(action: NavigationAction, statisticsDeck = selected) {
    function commit() {
      let browserReady = false;
      if (action.type === "navigate") {
        if (
          action.screen === "Card browser" &&
          screen !== action.screen &&
          !action.cardQuery &&
          action.browserMode !== "notes"
        )
          browserReady = browserCache.prepare(wide);
        else browserCache.cancel();
      }
      if (action.type === "navigate" && action.screen === "Statistics") {
        if (screen !== "Statistics") reports.open(30, statisticsDeck);
      } else if (
        action.type === "navigate" ||
        action.type === "builder" ||
        action.type === "created"
      )
        reports.cancel();
      if (
        action.type === "navigate" &&
        (action.screen !== "Card browser" ||
          (screen !== action.screen && !action.cardQuery && action.browserMode !== "notes")) &&
        action.screen !== "Deck library" &&
        !browserReady
      ) {
        startNavigation(() => {
          selectDestination(action.screen);
          dispatchNavigation(action);
        });
      } else dispatchNavigation(action);
    }
    if (
      inlineEditor &&
      (action.type === "navigate" || action.type === "builder" || action.type === "created")
    ) {
      leaveEditor(() => {
        closeEditor();
        commit();
      });
    } else commit();
  }
  const editorControls = (
    <EditorLayoutSelect
      value={editorLayout.layout}
      change={(layout) => {
        if (layout === editorLayout.layout) return;
        if (inlineEditor && layout === "dialog")
          leaveEditor(() => {
            closeEditor();
            editorLayout.change(layout);
          });
        else editorLayout.change(layout);
      }}
    />
  );
  const pinned = new Set(data.pinnedDecks);
  const deck = data.decks.find((d) => d.id === selected) || data.decks[0];
  // The browser inspector has its own open state. While away, keep the
  // library in the layout that navigation will restore on return.
  const libraryDetails =
    screen === "Deck library"
      ? detailsOpen && (wide || editor === undefined)
      : wide && selected !== undefined;
  const { preview, chooseFile } = useImportFile(
    () => dispatch({ type: "navigate", screen: "Import" }),
    setError,
  );
  function deckBuilt(id: number) {
    dispatch({ type: "created", id });
  }
  // Only return a promise for actual asynchronous work. Marking a dialog
  // trigger pending disables it and loses the focus target while opening.
  function native(action: NativeAction, deckId = screen === "Deck library" ? deck?.id : undefined) {
    if (action === "study" && !data.desktop && deckId !== undefined) {
      return startStudy(deckId);
    }
    if (action === "import") {
      chooseFile();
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
              {screen === "Import" && preview && data.desktop ? (
                <TextImport
                  key={preview.token}
                  initial={preview}
                  decks={data.decks}
                  choose={chooseFile}
                  close={() => dispatch({ type: "navigate", screen: "Deck library" })}
                />
              ) : screen === "Note types" ? (
                <TypeLibrary
                  key={data.profile}
                  desktop={data.desktop}
                  profile={data.profile}
                  revision={data.fetchedAt}
                  refresh={refresh}
                  wide={wide}
                  open={detailsOpen}
                  setOpen={(open) => dispatch({ type: "details", open })}
                />
              ) : screen === "Collection media" && data.desktop ? (
                <MediaLibrary
                  checked={(report) => dispatch({ type: "mediaChecked", report })}
                  key={data.profile}
                  profile={data.profile}
                  revision={data.fetchedAt}
                  wide={wide}
                  open={detailsOpen}
                  setOpen={(open) => dispatch({ type: "details", open })}
                  browse={(cardQuery) =>
                    dispatch({
                      type: "navigate",
                      screen: "Card browser",
                      cardQuery,
                      browserMode: "notes",
                    })
                  }
                />
              ) : screen === "Settings" && data.desktop ? (
                <SettingsScreen
                  profile={data.profile}
                  revision={data.fetchedAt}
                  refresh={refresh}
                  collapsed={data.sidebarCollapsed}
                  toggle={toggleRail}
                  profiles={() => native("profiles")}
                />
              ) : screen === "Sync" && data.desktop ? (
                <SyncScreen key={data.profile} profile={data.profile} revision={data.fetchedAt} />
              ) : screen === "Collection tools" && data.desktop ? (
                <CollectionTools
                  initialMedia={mediaReport}
                  key={data.profile}
                  profile={data.profile}
                  browse={(cardQuery, browserMode) =>
                    dispatch({ type: "navigate", screen: "Card browser", cardQuery, browserMode })
                  }
                />
              ) : screen === "Backups" && data.desktop ? (
                <BackupManager
                  key={data.profile}
                  profile={data.profile}
                  revision={data.fetchedAt}
                  refresh={refresh}
                  wide={wide}
                  open={detailsOpen}
                  setOpen={(open) => dispatch({ type: "details", open })}
                />
              ) : screen === "Deck builder" ? (
                <FilteredBuilder
                  key={filteredDeckId || 0}
                  deckId={filteredDeckId || 0}
                  searches={data.savedSearches}
                  refresh={refresh}
                  close={() => dispatch({ type: "navigate", screen: "Deck library" })}
                  built={deckBuilt}
                />
              ) : screen === "Statistics" && reports.report ? (
                <Statistics
                  key={data.profile}
                  decks={data.decks}
                  report={reports.report}
                  changeReport={reports.open}
                  revision={data.fetchedAt}
                  desktop={data.desktop}
                  study={(deckId) => native("study", deckId)}
                  browse={(cardQuery) =>
                    dispatch({ type: "navigate", screen: "Card browser", cardQuery })
                  }
                />
              ) : screen === "Time Machine" ? (
                <TimeMachine
                  initialSetId={historySetId}
                  revision={data.fetchedAt}
                  desktop={data.desktop}
                  profile={data.profile}
                  browse={(ids) => {
                    const prefix = "cid:" + ids.join(",");
                    dispatch({
                      type: "navigate",
                      screen: "Card browser",
                      browserMode: "cards",
                      cardQuery: prefix,
                      studySet: {
                        id: "timeline",
                        prefix,
                        ids,
                        suspended: 0,
                        missing: 0,
                        batches: [],
                      },
                    });
                  }}
                />
              ) : screen === "Study sets" ? (
                <StudySetLibrary
                  history={(historySetId) =>
                    dispatch({ type: "navigate", screen: "Time Machine", historySetId })
                  }
                  importFile={data.desktop ? chooseFile : undefined}
                  browse={(entry) =>
                    dispatch({
                      type: "navigate",
                      screen: "Card browser",
                      browserMode: "cards",
                      studySet: entry,
                      cardQuery: entry === "new" ? "" : entry.prefix,
                    })
                  }
                />
              ) : screen === "Card browser" ? (
                <div
                  className="browser-editor-workspace"
                  data-editor-layout={inlineEditor ? editorLayout.layout : undefined}
                >
                  <CardBrowser
                    cache={browserCache}
                    inlineEditing={inlineEditor}
                    editorControls={editorControls}
                    sourceHost={sourceHost}
                    decks={data.decks}
                    onDeckBuilt={deckBuilt}
                    key={JSON.stringify([data.profile, browserVisit])}
                    onExport={
                      data.desktop
                        ? (selection) => setExporting({ profile: data.profile, selection })
                        : undefined
                    }
                    savedSearches={data.savedSearches}
                    searchesOpen={!!searchesOpen}
                    showSearches={(open) => dispatch({ type: "savedSearches", open })}
                    cardInfo={!!cardInfo}
                    showInfo={(open) => dispatch({ type: "cardInfo", open })}
                    onChanged={refresh}
                    flagLabels={data.flagLabels}
                    editing={editor !== undefined}
                    onEdit={setEditor}
                    initialMode={browserMode}
                    initialQuery={cardQuery}
                    initialSet={studySet}
                    wide={wide}
                    open={detailsOpen}
                    onOpenChange={(open) => dispatch({ type: "details", open })}
                    desktop={data.desktop}
                    revision={data.fetchedAt}
                    onAdd={() => native("addNote")}
                  />
                  {inlineEditor && (
                    <InlineNoteEditor
                      key={JSON.stringify(editor)}
                      target={editor}
                      navigationRef={editorNavigation}
                      close={closeEditor}
                      saved={closeEditor}
                    />
                  )}
                </div>
              ) : null}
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
