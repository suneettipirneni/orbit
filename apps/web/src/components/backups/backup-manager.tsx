import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { CollectionIntro } from "../workspace/collection-intro";
import { PaneHeader } from "@orbit/ui/components/pane-header";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { WorkspacePath } from "../workspace/workspace-path";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { useReducer } from "react";
import { Archive, Plus, RefreshCw, Search } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { BackupSettingsControl } from "./backup-settings";
import { BackupPanel } from "./backup-details";
import { fileSize, dateTime } from "./format";

const list = (_: unknown, signal?: AbortSignal) => request("listBackups", {}, signal);
interface State {
  /** Search expression used to select matching records. */
  query: string;
  /** Current selection in the backup manager. */
  selected?: string;

  /** Text to present to the user. */
  message: string;
  /** Failure to report for the current operation. */
  error: string;
}
const initial: State = { query: "", message: "", error: "" };
interface BackupManagerProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Updates the controlled visibility. */
  setOpen: (open: boolean) => void;
  /** Version used to detect changes to the backup manager. */
  revision: number;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function BackupManager({
  profile,
  wide,
  open,
  setOpen,
  revision,
  refresh,
}: BackupManagerProps) {
  const [{ query, selected, message, error }, patch] = useReducer(
    (s: State, update: Partial<State>) => ({ ...s, ...update }),
    initial,
  );
  const { source: read, data, error: loadError } = useAsyncRead(list, profile, revision);
  const rows =
    data?.files.filter((f) =>
      (dateTime(f.modified) + " " + f.name).toLowerCase().includes(query.trim().toLowerCase()),
    ) || [];
  const file = rows.find((f) => f.id === selected) || (wide ? rows[0] : undefined);
  async function create(signal: AbortSignal) {
    patch({ error: "", message: "" });
    try {
      const created = await request("createBackup", {}, signal);
      patch({
        message: created ? "Backup created." : "Collection unchanged since the last backup.",
        selected: undefined,
        query: "",
      });
      refresh();
    } catch (e) {
      patch({ error: (e as Error).message });
    }
  }
  const empty = data?.files.length === 0;
  const refreshButton = (
    <Button variant="ghost" size="icon-sm" aria-label="Refresh backups" action={refresh}>
      <RefreshCw />
    </Button>
  );
  const createBackup = (
    <Button action={create}>
      <Plus />
      Create backup
    </Button>
  );
  return (
    <div className="workspace-body">
      <div className="content backup-manager @container">
        <WorkspacePath title="Backups">
          {empty ? (
            <>
              <BackupSettingsControl
                profile={profile}
                settings={data.retention}
                refresh={refresh}
                standalone
              />
              {refreshButton}
            </>
          ) : loadError ? (
            <>
              {createBackup}
              {refreshButton}
            </>
          ) : data ? (
            createBackup
          ) : null}
        </WorkspacePath>
        <header className="sr-only">
          <ScreenTitle>Restore points</ScreenTitle>
        </header>
        {loadError || error ? (
          <Alert variant="destructive">
            <AlertDescription>{loadError || error}</AlertDescription>
          </Alert>
        ) : (
          message && (
            <p role="status" className="backup-message">
              {message}
            </p>
          )
        )}
        {data && !empty && (
          <section
            className="grid items-center border-b border-line py-2 @min-[680px]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"
            role="region"
            aria-label="Backup totals"
          >
            <dl className="grid grid-cols-2 divide-x divide-border py-2">
              <div className="flex flex-col gap-0.5 px-4 first:pl-0">
                <dt className="text-xs text-muted-foreground">Saved backups</dt>
                <dd className="text-xl font-semibold tracking-tight tabular-nums">
                  {data.files.length.toLocaleString()}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 px-4 first:pl-0">
                <dt className="text-xs text-muted-foreground">Storage used</dt>
                <dd className="text-xl font-semibold tracking-tight tabular-nums">
                  {fileSize(data.files.reduce((n, f) => n + f.size, 0))}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 @min-[680px]:pl-4 @min-[680px]:border-t-0 @min-[680px]:border-l">
              <div className="grid gap-0.5">
                <h2 className="text-control font-medium">Retention policy</h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {data.retention.daily} daily · {data.retention.weekly} weekly ·{" "}
                  {data.retention.monthly} monthly
                </p>
              </div>
              <BackupSettingsControl
                profile={profile}
                settings={data.retention}
                refresh={refresh}
              />
            </div>
          </section>
        )}
        <section className="backup-files">
          {data && !empty && (
            <PaneHeader title="Backup history" className="px-0 py-2">
              <InputGroup className="search min-w-0 max-w-64 flex-1">
                <InputGroupInput
                  type="search"
                  placeholder="Search backups"
                  aria-label="Search backups"
                  value={query}
                  onChange={(e) => patch({ query: e.target.value })}
                />
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
              {refreshButton}
            </PaneHeader>
          )}
          <Read
            source={read}
            fallback={<SkeletonRows aria-label="Loading backups" rows={5} />}
            failure={() => null}
          >
            {(data) =>
              empty ? (
                <CollectionIntro
                  art="backups"
                  title="No backups yet"
                  description="Back up your notes and review history. Media files are stored separately."
                >
                  {createBackup}
                  <p className="mt-2 text-caption text-muted-foreground tabular-nums">
                    Retention · {data.retention.daily} daily · {data.retention.weekly} weekly ·{" "}
                    {data.retention.monthly} monthly
                  </p>
                </CollectionIntro>
              ) : rows.length ? (
                <div className="table-scroll">
                  <Table className="backup-table table-fixed">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Restore point</TableHead>
                        <TableHead className="text-right">Size</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((row) => (
                        <TableRow
                          key={row.id}
                          className="data-[state=selected]:bg-selected"
                          data-state={open && file?.id === row.id ? "selected" : undefined}
                          onClick={() => {
                            patch({ selected: row.id });
                            setOpen(true);
                          }}
                        >
                          <TableHead scope="row">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-auto max-w-full justify-start gap-2 px-0 py-1.5 text-left"
                              id={"backup-" + row.id}
                              aria-pressed={open && file?.id === row.id}
                              aria-haspopup={wide ? undefined : "dialog"}
                            >
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/50">
                                <Archive className="size-4 text-muted-foreground" />
                              </span>
                              <span className="grid min-w-0 gap-1">
                                <span>{dateTime(row.modified)}</span>
                                <span className="truncate text-xs font-normal text-muted-foreground">
                                  {row.name}
                                </span>
                              </span>
                            </Button>
                          </TableHead>
                          <TableCell>{fileSize(row.size)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <ResultMessage
                  icon={<Archive aria-hidden="true" />}
                  description="Try another name or clear your search."
                  action={
                    <Button variant="secondary" onClick={() => patch({ query: "" })}>
                      Clear search
                    </Button>
                  }
                >
                  No backups match this search.
                </ResultMessage>
              )
            }
          </Read>
        </section>
      </div>
      {data && file && open && (
        <BackupPanel
          key={file.id}
          file={file}
          profile={profile}
          current={data.current}
          wide={wide}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
}
