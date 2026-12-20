import { lazy } from "react";
const CardBrowser = lazy(() =>
  import("../card-browser/card-browser").then((m) => ({ default: m.CardBrowser })),
);
const FilteredBuilder = lazy(() =>
  import("../filtered-deck/builder").then((m) => ({ default: m.FilteredBuilder })),
);

import type { ExportSelection, NativeAction } from "@orbit/contracts";
import type { useImportFile } from "../text-import/use-import-file";
import type { useLibrary } from "./use-library";
import {
  TimeMachine,
  StudySetLibrary,
  Statistics,
  TypeLibrary,
  MediaLibrary,
  SettingsScreen,
  SyncScreen,
  CollectionTools,
  BackupManager,
  TextImport,
  InlineNoteEditor,
} from "./workspace-screens";
import type { useWorkspaceNavigation } from "./use-workspace-navigation";

type Library = ReturnType<typeof useLibrary>;
interface ScreenProps extends Pick<Library, "refresh" | "toggleRail"> {
  /** Snapshot used to render the screen. */
  data: NonNullable<Library["data"]>;
  /** Workspace that owns this view. */
  workspace: ReturnType<typeof useWorkspaceNavigation>;
  /** Files included in the current scope. */
  files: ReturnType<typeof useImportFile>;
  /** Dispatches an action to the desktop host. */
  native: (action: NativeAction, deckId?: number) => void | Promise<void | null>;
  /** Element that hosts the source panel. */
  sourceHost: HTMLDivElement | null;
  /** Starts an export for the current scope. */
  onExport: (selection: ExportSelection) => void;
}

export function ActiveScreen({
  workspace,
  files,
  data,
  refresh,
  toggleRail,
  native,
  sourceHost,
  onExport,
}: ScreenProps) {
  const {
    navigation,
    dispatch,
    browserCache,
    reports,
    editor,
    editorNavigation,
    editorLayout,
    inlineEditor,
    setEditor,
    closeEditor,
    editorControls,
  } = workspace;
  const {
    screen,
    filteredDeckId,
    mediaReport,
    cardQuery,
    studySet,
    historySetId,
    browserMode,
    browserVisit,
    wide,
    detailsOpen,
    cardInfo,
    searchesOpen,
  } = navigation;
  const { preview, chooseFile } = files;
  function deckBuilt(id: number) {
    dispatch({ type: "created", id });
  }

  switch (screen) {
    // The shell keeps this screen mounted in Activity to preserve deck selection and scroll.
    case "Deck library":
      return null;
    case "Import":
      if (!preview) return null;
      if (!data.desktop) return null;
      return (
        <TextImport
          key={preview.token}
          initial={preview}
          decks={data.decks}
          choose={chooseFile}
          close={() => dispatch({ type: "navigate", screen: "Deck library" })}
        />
      );
    case "Note types":
      return (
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
      );
    case "Collection media":
      if (!data.desktop) return null;
      return (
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
      );
    case "Settings":
      if (!data.desktop) return null;
      return (
        <SettingsScreen
          profile={data.profile}
          revision={data.fetchedAt}
          refresh={refresh}
          collapsed={data.sidebarCollapsed}
          toggle={toggleRail}
          profiles={() => native("profiles")}
        />
      );
    case "Sync":
      if (!data.desktop) return null;
      return <SyncScreen key={data.profile} profile={data.profile} revision={data.fetchedAt} />;
    case "Collection tools":
      if (!data.desktop) return null;
      return (
        <CollectionTools
          initialMedia={mediaReport}
          key={data.profile}
          profile={data.profile}
          browse={(cardQuery, browserMode) =>
            dispatch({ type: "navigate", screen: "Card browser", cardQuery, browserMode })
          }
        />
      );
    case "Backups":
      if (!data.desktop) return null;
      return (
        <BackupManager
          key={data.profile}
          profile={data.profile}
          revision={data.fetchedAt}
          refresh={refresh}
          wide={wide}
          open={detailsOpen}
          setOpen={(open) => dispatch({ type: "details", open })}
        />
      );
    case "Deck builder":
      return (
        <FilteredBuilder
          key={filteredDeckId || 0}
          deckId={filteredDeckId || 0}
          searches={data.savedSearches}
          refresh={refresh}
          close={() => dispatch({ type: "navigate", screen: "Deck library" })}
          built={deckBuilt}
        />
      );
    case "Statistics":
      if (!reports.report) return null;
      return (
        <Statistics
          key={data.profile}
          decks={data.decks}
          report={reports.report}
          changeReport={reports.open}
          revision={data.fetchedAt}
          desktop={data.desktop}
          study={(deckId) => native("study", deckId)}
          browse={(cardQuery) => dispatch({ type: "navigate", screen: "Card browser", cardQuery })}
        />
      );
    case "Time Machine":
      return (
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
      );
    case "Study sets":
      return (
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
      );
    case "Card browser":
      return (
        <div
          className="browser-editor-workspace"
          data-editor-layout={inlineEditor ? editorLayout.layout : undefined}
        >
          <CardBrowser
            cache={browserCache}
            inlineEditing={!!inlineEditor}
            editorControls={editorControls}
            sourceHost={sourceHost}
            decks={data.decks}
            onDeckBuilt={deckBuilt}
            key={JSON.stringify([data.profile, browserVisit])}
            onExport={data.desktop ? onExport : undefined}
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
              target={inlineEditor}
              navigationRef={editorNavigation}
              close={closeEditor}
              saved={closeEditor}
            />
          )}
        </div>
      );
    default:
      return screen satisfies never;
  }
}
