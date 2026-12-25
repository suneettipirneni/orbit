import { useState } from "react";
import {
  History,
  ChevronRight,
  FolderOpen,
  Plus,
  Search,
  Share,
  Grid2X2,
  List,
} from "lucide-react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { itemColor } from "../../lib/item-color";
import { useShelfReport } from "./use-shelf-report";
import { Button } from "@orbit/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { CollectionIntro } from "../workspace/collection-intro";
import { WorkspacePath } from "../workspace/workspace-path";
import { DeletedSets } from "./deleted-sets";
import { loadStudySet, shareCards, type StudySetEntry } from "./study-set-actions";

interface StudySetLibraryProps {
  /** Undoes or redoes a mask edit. */
  history: (id?: string) => void;
  /** Opens the file picker to import a study set. */
  importFile?: () => void;
  /** Opens the matching cards in the browser. */
  browse: (entry: StudySetEntry) => void;
}

export function StudySetLibrary({ history, importFile, browse }: StudySetLibraryProps) {
  const { data, error } = useShelfReport();
  const [view, changeView] = useState<"grid" | "list">("grid");
  const [query, search] = useState("");
  const [failure, fail] = useState("");
  const [message, notify] = useState("");
  const sets = data?.sets.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()));
  async function open(signal: AbortSignal, id: string, shareAs?: string) {
    if (!data) return;
    fail("");
    notify("");
    try {
      const source = await loadStudySet(
        data.collectionId,
        { id, from: id === "recent" ? data.today : undefined },
        signal,
      );
      if (signal.aborted) return;
      if (!shareAs) return browse(source);
      if (source.missing)
        return fail("Some cards are unavailable. Open the set to share only the matching cards.");
      const result = await shareCards(data, shareAs, source.ids);
      if (result.saved) notify("Shared " + shareAs + " in " + result.name);
    } catch (e) {
      if (!signal.aborted) fail((e as Error).message);
    }
  }
  const create = (
    <Button
      onClick={() => browse("new")}
      title="New set"
      className={data?.sets.length ? "@max-[440px]:size-8 @max-[440px]:px-0" : ""}
    >
      <Plus />
      <span className={data?.sets.length ? "@max-[440px]:sr-only" : ""}>New set</span>
    </Button>
  );
  return (
    <section className="content @container set-library">
      <WorkspacePath title="Study sets">
        <Button
          variant="ghost"
          title="Open Time Machine"
          aria-label="Open Time Machine"
          className="@max-[600px]:size-8 @max-[600px]:px-0"
          onClick={() => history()}
        >
          <History /> <span className="@max-[600px]:sr-only">Time Machine</span>
        </Button>
        {importFile && (
          <Button
            variant="outline"
            title="Open file…"
            className="@max-[510px]:size-8 @max-[510px]:px-0"
            onClick={importFile}
          >
            <FolderOpen />
            <span className="@max-[510px]:sr-only">Open file…</span>
          </Button>
        )}
        {!!data?.sets.length && create}
      </WorkspacePath>
      {(error || failure) && (
        <p role="alert" className="text-control text-destructive">
          {error || failure}
        </p>
      )}
      {message && (
        <p role="status" className="text-control text-muted-foreground">
          {message}
        </p>
      )}
      {!data && !error && <SkeletonRows rows={4} />}
      {data && (
        <>
          <Button
            className="set-today h-auto w-full justify-start gap-3 text-left whitespace-normal"
            variant="ghost"
            action={(signal) => open(signal, "recent")}
          >
            <span aria-hidden="true" className="set-day">
              <span>{new Date(data.today).toLocaleDateString(undefined, { month: "short" })}</span>
              {new Date(data.today).getDate()}
            </span>
            <span className="set-day-summary flex-1">
              Unsuspended today
              <span className="block font-normal text-caption text-muted-foreground">
                Since{" "}
                {new Date(data.today).toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                })}{" "}
                <span className="@max-[360px]:hidden">· Choose a time range</span>
              </span>
            </span>
            <ChevronRight className="text-muted-foreground" />
          </Button>
          {!data.sets.length ? (
            <CollectionIntro
              art="check"
              title="Keep cards together across decks"
              description="Pick cards in the browser to study or share as a set. Each card keeps its deck and review history."
            >
              {create}
            </CollectionIntro>
          ) : (
            <section aria-labelledby="saved-study-sets">
              <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="saved-study-sets" className="mr-auto text-title">
                  Saved sets{" "}
                  <span className="ml-1 font-normal text-control text-muted-foreground">
                    {data.sets.length.toLocaleString()}
                  </span>
                </h2>
                <InputGroup className="set-search min-w-36 max-w-60 flex-1 @max-[440px]:order-last @max-[440px]:min-w-full">
                  <InputGroupInput
                    type="search"
                    aria-label="Search sets"
                    placeholder="Search sets"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                </InputGroup>
                <ViewSwitch
                  label="Display"
                  value={view}
                  onChange={changeView}
                  options={[
                    { value: "grid", label: <Grid2X2 />, name: "Grid view" },
                    { value: "list", label: <List />, name: "List view" },
                  ]}
                />
              </div>
              <ul className={view === "grid" ? "set-grid" : "set-list"}>
                {sets?.map(({ id, name, count }) => (
                  <li key={id} className="flex min-w-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      className="set-open h-auto min-w-0 flex-1 justify-start gap-3"
                      action={(signal) => open(signal, id)}
                    >
                      <span className="set-folder" data-tone={itemColor(name)} aria-hidden="true" />
                      <span className="set-name truncate" title={name}>
                        {name}
                      </span>
                      <span className="ml-auto shrink-0 font-normal text-caption text-muted-foreground tabular-nums">
                        {count.toLocaleString()} {count === 1 ? "card" : "cards"}
                      </span>
                    </Button>
                    <div className="set-actions flex">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={"View history for " + name}
                        title="View in Time Machine"
                        onClick={() => history(id)}
                      >
                        <History />
                      </Button>
                      {importFile && (
                        <Button
                          variant="ghost"
                          disabled={!count}
                          size="icon-sm"
                          aria-label={"Share " + name}
                          title="Share for study"
                          action={(signal) => open(signal, id, name)}
                        >
                          <Share />
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {!sets?.length && (
                <p role="status" className="py-6 text-center text-control text-muted-foreground">
                  No sets match your search.
                </p>
              )}
            </section>
          )}
          <DeletedSets
            data={data}
            failed={fail}
            restored={(name) => {
              fail("");
              notify("Restored " + name + ".");
            }}
          />
        </>
      )}
    </section>
  );
}

export default StudySetLibrary;
