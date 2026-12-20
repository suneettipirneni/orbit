import { useButtonAction } from "@orbit/react-hooks";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useReducer } from "react";
import { X } from "lucide-react";
import type { SavedSearch, SavedSearchChange } from "@orbit/contracts";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { SavedSearchForm, type Expression } from "./saved-search-form";
import { SavedSearchList } from "./saved-search-list";

const trigger = () => document.getElementById("saved-searches-trigger");
type View = { type: "list" } | { type: "edit"; original?: SavedSearch };
interface State {
  /** Current presentation of the data. */
  view: View;
  /** Whether removal is in progress. */
  removing: boolean;

  /** Failure to report for the current operation. */
  error: string;
}
type Action =
  | { type: "view"; view: View }
  | { type: "remove"; value: boolean }
  | { type: "submit" }
  | { type: "error"; message: string };
const initial: State = { view: { type: "list" }, removing: false, error: "" };
function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "view":
      return { ...initial, view: action.view };
    case "remove":
      return { ...state, removing: action.value, error: "" };
    case "submit":
      return { ...state, error: "" };
    case "error":
      return { ...state, error: action.message };
  }
}

interface Props {
  /** Saved searches available in the current profile. */
  saved: SavedSearch[];
  /** Value in effect when this snapshot was taken. */
  current: Expression;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reports a change to the underlying data. */
  changed: () => void;
  /** Starts work through the shared action controller. */
  run: (query: string) => void;
}
export function SavedSearchPanel({ saved, current, wide, close, changed, run }: Props) {
  const { pending: busy, run: execute } = useButtonAction();
  const [{ view, error, removing }, dispatch] = useReducer(reduce, initial);
  const original = view.type === "edit" ? view.original : undefined;
  function exit() {
    if (!busy) {
      close();
      trigger()?.focus();
    }
  }
  async function change(input: SavedSearchChange) {
    return execute(async (signal) => {
      dispatch({ type: "submit" });
      try {
        await request("changeSavedSearch", input, signal);
        await changed();
        dispatch({ type: "view", view: { type: "list" } });
      } catch (e) {
        dispatch({
          type: "error",
          message: e instanceof Error ? e.message : "Could not update the saved searches.",
        });
      }
    });
  }
  const cancel = () =>
    removing
      ? dispatch({ type: "remove", value: false })
      : dispatch({ type: "view", view: { type: "list" } });
  const title =
    view.type === "list"
      ? "Saved searches"
      : removing
        ? "Remove saved search?"
        : original
          ? "Edit saved search"
          : "Save search";
  const count = saved.length + " saved " + (saved.length === 1 ? "search" : "searches");
  return (
    <DetailDrawer
      inline={wide}
      open
      title={title}
      description={view.type === "list" ? count : original?.name || "Current browser search"}
      onOpenChange={(open) => {
        if (!open) exit();
      }}
      returnFocus={trigger}
      closeIcon={<X />}
      actions={
        view.type === "list" ? (
          <>
            <Button variant="outline" onClick={exit}>
              Close
            </Button>
            <Button onClick={() => dispatch({ type: "view", view: { type: "edit" } })}>
              Save current search
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" disabled={busy} onClick={cancel}>
              {removing ? "Keep search" : "Cancel"}
            </Button>
            {removing && original ? (
              <Button
                className="remove-confirm"
                disabled={busy}
                action={() => change({ action: "delete", original })}
              >
                Remove search
              </Button>
            ) : (
              <Button type="submit" form="saved-search-form" disabled={busy}>
                {original ? "Save changes" : "Save search"}
              </Button>
            )}
          </>
        )
      }
    >
      {view.type === "list" ? (
        <SavedSearchList
          saved={saved}
          run={(query) => {
            run(query);
            trigger()?.focus();
          }}
          edit={(item) => dispatch({ type: "view", view: { type: "edit", original: item } })}
        />
      ) : (
        <>
          <div hidden={removing}>
            <SavedSearchForm
              original={original}
              current={current}
              busy={busy || removing}
              submit={(name, expression) =>
                void change({ action: "save", original, name, ...expression })
              }
              remove={() => dispatch({ type: "remove", value: true })}
            />
          </div>
          {removing && (
            <p className="saved-empty">
              Remove “{original?.name}” from this collection’s saved searches?
            </p>
          )}
        </>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
