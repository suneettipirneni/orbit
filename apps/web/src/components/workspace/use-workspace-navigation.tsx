import { useReportNavigation } from "../statistics/use-statistics";
import { useBrowserCache } from "../card-browser/browser-cache";
import type { EditorNavigation } from "../note-editor/use-editor-navigation";
import { EditorLayoutSelect, useEditorLayout } from "../card-browser/editor-layout";
import { useTransition, useOptimistic, useReducer, useRef } from "react";
import type { useLibrary } from "./use-library";
import { navigate, initialNavigation, type NavigationAction } from "./navigation";
import { useWorkspaceEditor } from "./use-workspace-editor";

type Library = ReturnType<typeof useLibrary>;

// A navigation that leaves the inline editor can be deferred by its draft
// guard. Prepare the destination only after the editor allows the transition.
export function useWorkspaceNavigation(
  fetchedAt: NonNullable<Library["data"]>["fetchedAt"],
  setError: Library["setError"],
) {
  const [navigation, dispatchNavigation] = useReducer(navigate, undefined, initialNavigation);
  const { screen, selected, wide } = navigation;
  const browserCache = useBrowserCache(fetchedAt);
  const reports = useReportNavigation(screen === "Statistics", fetchedAt);
  const [destination, selectDestination] = useOptimistic(screen);
  const [navigating, startNavigation] = useTransition();
  const { editor, setEditor: openEditor, close: closeEditor } = useWorkspaceEditor(setError);
  const editorNavigation = useRef<EditorNavigation>(null);
  const editorLayout = useEditorLayout();
  const inlineEditor =
    screen === "Card browser" &&
    editorLayout.layout !== "dialog" &&
    editor !== undefined &&
    editor !== "new" &&
    !("copy" in editor)
      ? editor
      : undefined;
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
      } else if (action.type === "create" && action.open) {
        startNavigation(() => dispatchNavigation(action));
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

  return {
    navigation,
    dispatch,
    browserCache,
    reports,
    destination,
    navigating,
    editor,
    editorNavigation,
    editorLayout,
    inlineEditor,
    setEditor,
    closeEditor,
    editorControls,
  };
}
