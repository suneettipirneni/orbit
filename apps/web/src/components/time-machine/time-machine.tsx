import { indexActivity } from "./activity-index";
import { useMemo, useState } from "react";
import { useAsyncRead } from "@orbit/react-hooks";
import { type Comparison, type TimeRange, type Commands } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { SelectField } from "@orbit/ui/components/select-field";
import { Popover, PopoverContent, PopoverTrigger } from "@orbit/ui/components/ui/popover";
import { RangeCalendar } from "./range-calendar";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import {
  Folders,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { request } from "../../lib/api";
import { CollectionIntro } from "../workspace/collection-intro";
import { WorkspacePath } from "../workspace/workspace-path";
import { Timeline, dateRange } from "./timeline";
import { Results } from "./results";

type Overview = Commands["timeMachine"]["output"];
interface Props {
  /** Set ID supplied when the view opens. */
  initialSetId?: string;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Version used to detect changes to the time machine. */
  revision: number;
  /** Opens the matching cards in the browser. */
  browse: (ids: number[]) => void;
}
const day = 86400000;
const presets = ["Last hour", "Today", "7 days", "30 days"] as const;
type Preset = (typeof presets)[number];
const load = (setId: string | undefined, signal: AbortSignal) =>
  request("timeMachine", { setId }, signal);
function windowOf(info: Overview, preset: Preset): TimeRange {
  const to = info.now;
  const from =
    preset === "Today"
      ? info.today
      : to - (preset === "Last hour" ? 3600000 : preset === "7 days" ? 7 * day : 30 * day);
  return { from, to };
}
export function TimeMachine(props: Props) {
  const [setId, scopeTo] = useState(props.initialSetId);
  const [version, reload] = useState(0);
  const { data, error } = useAsyncRead(load, setId, props.revision + "-" + version, {
    keepPrevious: true,
  });
  const refresh = () => reload((v) => v + 1);
  return (
    <section className="content @container tm-explorer">
      {data && !error ? (
        <Explorer
          key={data.collectionId}
          {...props}
          info={data}
          refresh={refresh}
          scopeTo={scopeTo}
        />
      ) : (
        <>
          <WorkspacePath title="Time Machine" />
          <p role={error ? "alert" : "status"}>
            {error || "Reading changes…"}
            {error && (
              <Button
                variant="outline"
                onClick={() => {
                  scopeTo(undefined);
                  refresh();
                }}
              >
                Show collection
              </Button>
            )}
          </p>
        </>
      )}
    </section>
  );
}
interface ExplorerProps extends Props {
  /** Snapshot used to populate the details view. */
  info: Overview;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Restricts the view to the selected source. */
  scopeTo: (id?: string) => void;
}

export function Explorer({ info, refresh, scopeTo, ...props }: ExplorerProps) {
  const [preset, choose] = useState<Preset>(info.setId ? "30 days" : "Today");
  const [custom, focus] = useState<TimeRange>();
  const [selection, select] = useState<TimeRange>();
  const scope = custom ?? windowOf(info, preset);
  const range = selection ?? scope;
  const activity = useMemo(() => indexActivity(info.activity), [info.activity]);
  const [modal, open] = useState<"info" | "clear">();
  const [calendar, showCalendar] = useState(false);
  const [error, fail] = useState("");
  const [filters, filter] = useState<Pick<Comparison, "mode" | "category" | "query" | "page">>({
    mode: "changes",
    category: "All",
    query: "",
    page: 0,
  });
  const input = {
    ...filters,
    setId: info.setId,
    collectionId: info.collectionId,
    from: range.from,
    to: range.to,
  };
  function change(next?: TimeRange) {
    select(next);
    filter((f) => ({ ...f, page: 0 }));
  }
  function center(next?: TimeRange) {
    focus(next);
    change();
  }
  function changeScope(id?: string) {
    scopeTo(id);
    filter((f) => ({ ...f, query: "", category: "All", page: 0 }));
  }
  function shift(dir: number) {
    const width = Math.max(1, scope.to - scope.from + 1);
    const to = Math.min(
      info.now,
      Math.max(info.now - 30 * day + width - 1, scope.to + dir * width),
    );
    center({ from: to - width + 1, to });
  }
  function display(kind: typeof modal) {
    fail("");
    open(kind);
  }
  return (
    <>
      <WorkspacePath
        title="Time Machine"
        detail={
          <SelectField
            aria-label="Study set scope"
            title={info.sets.find((set) => set.id === info.setId)?.name ?? "Entire collection"}
            size="sm"
            className="max-w-[260px] @max-[530px]:max-w-full @max-[530px]:w-full"
            leading={<Folders />}
            value={info.setId ?? ""}
            items={[
              { label: "Entire collection", value: "" },
              ...info.sets.map((set) => ({ label: set.name, value: set.id })),
            ]}
            onValueChange={(id) => changeScope(id || undefined)}
          />
        }
      >
        <Button variant="ghost" size="icon-sm" aria-label="Refresh history" onClick={refresh}>
          <RefreshCw />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="About Time Machine"
          onClick={() => display("info")}
        >
          <Info />
        </Button>
      </WorkspacePath>
      {info.warning && <p role="alert">{info.warning}</p>}

      {info.activity.length ? (
        <>
          <Timeline
            date={
              <div className="tm-nav">
                <Popover open={calendar} onOpenChange={showCalendar}>
                  <PopoverTrigger
                    render={<Button className="tm-date" variant="ghost" />}
                    aria-label="Calendar"
                    title="Select dates"
                  >
                    <span className="truncate @max-[410px]:hidden">{dateRange(range)}</span>
                    <span className="hidden truncate @max-[410px]:inline">
                      {dateRange(range, true)}
                    </span>
                    <ChevronDown />
                  </PopoverTrigger>
                  {calendar && (
                    <PopoverContent
                      sideOffset={8}
                      alignOffset={6}
                      align="start"
                      aria-label="Select dates"
                      className="tm-date-panel"
                    >
                      <RangeCalendar
                        now={info.now}
                        activity={activity}
                        initial={range}
                        cancel={() => showCalendar(false)}
                        apply={(value) => {
                          center(value);
                          showCalendar(false);
                        }}
                      />
                    </PopoverContent>
                  )}
                </Popover>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Earlier period"
                  disabled={scope.from <= info.now - 30 * day}
                  onClick={() => shift(-1)}
                >
                  <ChevronLeft />
                </Button>

                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Later period"
                  disabled={scope.to >= info.now}
                  onClick={() => shift(1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            }
            periods={
              <ViewSwitch
                label="Time period"
                value={custom ? "Custom" : preset}
                options={presets.map((value) => ({ value, label: value }))}
                onChange={(item) => {
                  if (item !== "Custom") {
                    choose(item);
                    center();
                  }
                }}
              />
            }
            activity={activity}
            scope={scope}
            range={range}
            change={change}
            zoom={() => center(range)}
            reset={() => center()}
          />
          <Results
            {...props}
            sets={info.sets}
            refresh={refresh}
            scopeTo={(id) => {
              choose("30 days");
              center();
              filter({ mode: "changes", category: "All", query: "", page: 0 });
              scopeTo(id);
            }}
            input={input}
            filter={filter}
          />
        </>
      ) : (
        <CollectionIntro
          art="history"
          title="No recorded changes"
          description={
            info.setId
              ? "This set has no changes in the last 30 days."
              : "Edit a note, flag a card or study a deck. Orbit keeps the last 30 days of changes on this device."
          }
        >
          {info.setId ? (
            <Button onClick={() => changeScope()}>Show collection</Button>
          ) : (
            <Button variant="outline" onClick={() => display("info")}>
              How it works
            </Button>
          )}
        </CollectionIntro>
      )}
      {modal && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) display(undefined);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {modal === "clear" ? "Clear Time Machine?" : "About Time Machine"}
              </DialogTitle>
              <DialogDescription>
                {modal === "clear"
                  ? "This permanently clears history for the entire profile, including Unsuspended today. Cards and saved sets stay intact."
                  : "Orbit keeps up to 30 days of changes on this device, separate from Anki sync and backups."}
              </DialogDescription>
            </DialogHeader>
            {modal === "info" ? (
              <>
                <div className="space-y-3 text-control">
                  <p>
                    <strong>Net changes</strong> compares the first and last recorded value for each
                    property. <strong>All events</strong> includes intermediate edits, undo and
                    redo. Expand a net change to follow the individual steps in order.
                  </p>
                  <p>
                    Use Filters or type a query like <code>tag:lecture steps:&gt;1</code>. Card
                    filters use current values. Before, after and source refer to the recorded
                    change.
                  </p>
                  <p>
                    Tracked actions include card creation, removal, suspension, burial, flags, tags,
                    deck moves and names, note fields and types, scheduling, review counts and study
                    set edits.
                  </p>
                  <p>
                    History starts when Orbit records an edit. It can include excerpts of edited
                    fields and deleted cards. Sync, external edits and full imports are outside this
                    history.
                  </p>
                  <p>
                    Select a study set to see its current cards’ history, including edits before
                    they joined, and the set’s own changes, including removals. Card titles and
                    links use your current collection.
                  </p>
                </div>
                <DialogFooter>
                  <Button variant="destructive" onClick={() => display("clear")}>
                    <Trash2 />
                    Clear history…
                  </Button>
                  <Button onClick={() => display(undefined)}>Done</Button>
                </DialogFooter>
              </>
            ) : (
              <>
                {error && <p role="alert">{error}</p>}
                <DialogFooter>
                  <Button variant="ghost" onClick={() => display(undefined)}>
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    action={async () => {
                      try {
                        await request("clearTimeMachine", { collectionId: info.collectionId });
                        center();
                        refresh();
                        display(undefined);
                      } catch (e) {
                        fail((e as Error).message);
                      }
                    }}
                  >
                    Clear history
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export default TimeMachine;
