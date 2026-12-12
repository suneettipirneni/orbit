import { InlineNoteEditor } from "../note-editor/inline-note-editor";
import type { EditorNavigation } from "../note-editor/use-editor-navigation";
import { EditorLayoutSelect, useEditorLayout } from "../card-browser/editor-layout";
import { SidebarProvider, SidebarInset } from "@orbit/ui/components/ui/sidebar";
import { TooltipProvider } from "@orbit/ui/components/ui/tooltip";
import { WorkspaceLocation } from "./workspace-path";
import { DesktopPrompts } from "./desktop-prompts";
import { ProfileManager } from "../settings/profile-manager";
import { DesktopExit } from "./desktop-exit";
import { TypeLibrary } from "../type-library/type-library";
import { useReducer, useState, useRef, type CSSProperties } from "react";
import type { ExportSelection, NativeAction } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { deckQuery } from "../deck-library/deck-query";
import { useImportFile } from "../text-import/use-import-file";
import { MediaLibrary } from "../media-library/media-library";
import { FieldManager } from "../field-manager/field-manager";
import { TextImport } from "../text-import/text-import";
import { ExportDialog } from "../export/export-dialog";
import { SettingsScreen } from "../settings/settings-screen";
import { SyncScreen } from "../sync/sync-screen";
import { CollectionTools } from "../collection-tools/collection-tools";
import { BackupManager } from "../backups/backup-manager";
import { FilteredBuilder } from "../filtered-deck/builder";
import { DeckLibrary } from "../deck-library/deck-library";
import { NoteEditor } from "../note-editor/note-editor";
import { NewDeck } from "../deck-library/new-deck";
import { CardBrowser } from "../card-browser/card-browser";
import { Sidebar } from "./sidebar";
import { useLibrary } from "./use-library";
import { navigate, initialNavigation, type NavigationAction } from "./navigation";
import { useWorkspaceEvents } from "./use-workspace-events";
import { useWorkspaceEditor } from "./use-workspace-editor";
import { Statistics } from "../statistics/statistics";

export function Workspace() {
  const library = useLibrary();
  if (!library.data)
    return (
      <main className="loading">
        <DesktopExit />
        {library.error || "Opening collection…"}
        {library.error && <Button onClick={library.refresh}>Retry</Button>}
      </main>
    );
  return (
    <>
      <DesktopExit />
      <ProfileWorkspace key={library.data.profile} {...library} data={library.data} />
    </>
  );
}

type Library = ReturnType<typeof useLibrary>;
function ProfileWorkspace({
  data,
  error,
  refresh,
  toggleRail,
  setError,
}: Library & { data: NonNullable<Library["data"]> }) {
  const [
    {
      screen,
      selected,
      filteredDeckId,
      mediaReport,
      cardQuery,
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
  function dispatch(action: NavigationAction) {
    if (
      inlineEditor &&
      (action.type === "navigate" || action.type === "builder" || action.type === "created")
    ) {
      leaveEditor(() => {
        closeEditor();
        dispatchNavigation(action);
      });
    } else dispatchNavigation(action);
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
  const deck = data.decks.find((d) => d.id === selected) || data.decks[0];
  const { preview, chooseFile } = useImportFile(
    () => dispatch({ type: "navigate", screen: "Import" }),
    setError,
  );
  function deckBuilt(id: number) {
    dispatch({ type: "created", id });
    void refresh();
  }
  function native(action: NativeAction, deckId = screen === "Deck library" ? deck?.id : undefined) {
    if (action === "import") {
      void chooseFile();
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
    void request("native", {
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
          navigate={(screen) => dispatch({ type: "navigate", screen })}
          desktop={data.desktop}
          decks={data.decks}
          searchCards={(cardQuery) =>
            dispatch({ type: "navigate", screen: "Card browser", cardQuery })
          }
          pins={data.decks.filter((d) => data.pinnedDecks.includes(d.id))}
          selectDeck={(id) => {
            dispatch({ type: "navigate", screen: "Deck library" });
            dispatch({ type: "selectDeck", id });
          }}
          profile={data.profile}
          native={native}
        />
        <SidebarInset className="canvas min-w-0">
          <WorkspaceLocation
            value={{
              profile: data.profile,
              error: screen === "Deck library" ? undefined : error,
              home: () => dispatch({ type: "navigate", screen: "Deck library" }),
            }}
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
            ) : screen === "Statistics" ? (
              <Statistics
                key={data.profile}
                decks={data.decks}
                initialDeck={selected}
                revision={data.fetchedAt}
                desktop={data.desktop}
                study={(deckId) => native("study", deckId)}
                browse={(cardQuery) =>
                  dispatch({ type: "navigate", screen: "Card browser", cardQuery })
                }
              />
            ) : screen === "Card browser" ? (
              <div
                className="browser-editor-workspace"
                data-editor-layout={inlineEditor ? editorLayout.layout : undefined}
              >
                <CardBrowser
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
                    saved={() => {
                      closeEditor();
                      void refresh();
                    }}
                  />
                )}
              </div>
            ) : (
              <DeckLibrary
                key={data.profile}
                manageFields={() => dispatch({ type: "fields", open: true })}
                refresh={refresh}
                editFilter={(id) => dispatch({ type: "builder", id })}
                onPin={(id, pinned) =>
                  void request("pinDeck", { deckId: id, pinned }).then(refresh, (e: Error) =>
                    setError(e.message),
                  )
                }
                data={data}
                deck={deck}
                showStatistics={(id) => {
                  dispatch({ type: "selectDeck", id });
                  dispatch({ type: "navigate", screen: "Statistics" });
                }}
                browseCard={(id) =>
                  dispatch({ type: "navigate", screen: "Card browser", cardQuery: "cid:" + id })
                }
                browseDeck={(id) =>
                  dispatch({
                    type: "navigate",
                    screen: "Card browser",
                    cardQuery: deckQuery(data.decks, id),
                  })
                }
                wide={wide}
                detailsOpen={detailsOpen && (wide || editor === undefined)}
                error={error}
                onCreate={() => dispatch({ type: "create", open: true })}
                onSelect={(id) => dispatch({ type: "selectDeck", id })}
                onOpenChange={(open) => dispatch({ type: "details", open })}
                native={native}
              />
            )}
          </WorkspaceLocation>
        </SidebarInset>
        {editor !== undefined && !inlineEditor && (
          <NoteEditor
            key={JSON.stringify(editor)}
            target={editor === "new" ? undefined : editor}
            deckId={screen === "Deck library" ? deck?.id : undefined}
            close={closeEditor}
            saved={() => {
              closeEditor();
              void refresh();
            }}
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
              void refresh();
            }}
          />
        )}
        {creating && (
          <NewDeck
            filtered={() => dispatch({ type: "builder" })}
            close={() => dispatch({ type: "create", open: false })}
            created={(id) => {
              dispatch({ type: "created", id });
              void refresh();
            }}
          />
        )}
        {data.desktop && <DesktopPrompts />}
        {data.desktop && <ProfileManager />}
      </SidebarProvider>
    </TooltipProvider>
  );
}
