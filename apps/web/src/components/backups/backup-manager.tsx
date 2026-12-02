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
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { BackupSettingsControl } from "./backup-settings";
import { BackupPanel } from "./backup-details";
import { fileSize, dateTime } from "./format";

const list = () => request("listBackups", {});
interface State {
  query: string;
  selected?: string;
  busy: boolean;
  message: string;
  error: string;
}
const initial: State = { query: "", busy: false, message: "", error: "" };
export function BackupManager({
  profile,
  wide,
  open,
  setOpen,
  revision,
  refresh,
}: {
  profile: string;
  wide: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  revision: number;
  refresh: () => void;
}) {
  const [{ query, selected, busy, message, error }, patch] = useReducer(
    (s: State, update: Partial<State>) => ({ ...s, ...update }),
    initial,
  );
  const { fields: data, error: loadError } = useBrowserDetails(list, profile, revision);
  const rows =
    data?.files.filter((f) =>
      (dateTime(f.modified) + " " + f.name).toLowerCase().includes(query.trim().toLowerCase()),
    ) || [];
  const file = rows.find((f) => f.id === selected) || (wide ? rows[0] : undefined);
  async function create() {
    patch({ busy: true, error: "", message: "" });
    try {
      const created = await request("createBackup", {});
      patch({
        message: created ? "Backup created." : "Collection unchanged since the last backup.",
        selected: undefined,
        query: "",
      });
      refresh();
    } catch (e) {
      patch({ error: (e as Error).message });
    } finally {
      patch({ busy: false });
    }
  }
  return (
    <div className="workspace-body">
      <div className="content backup-manager @container">
        <WorkspacePath title="Backups">
          <Button onClick={() => void create()} disabled={busy}>
            <Plus />
            {busy ? "Creating…" : "Create backup"}
          </Button>
        </WorkspacePath>
        <header className="mt-7 mb-5">
          <ScreenTitle>Restore points</ScreenTitle>
          <p className="mt-1 text-control text-muted-foreground">
            Saved copies of your collection and review history.
          </p>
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
        {data && (
          <section
            className="mt-5 mb-6 grid gap-0 overflow-hidden rounded-xl border border-border @min-[680px]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"
            aria-label="Backup totals"
          >
            <dl className="grid grid-cols-2 divide-x divide-border bg-card py-5">
              <div className="flex flex-col gap-2 px-5">
                <dt className="text-xs text-muted-foreground">Saved backups</dt>
                <dd className="text-xl font-semibold tracking-tight tabular-nums">
                  {data.files.length.toLocaleString()}
                </dd>
              </div>
              <div className="flex flex-col gap-2 px-5">
                <dt className="text-xs text-muted-foreground">Storage used</dt>
                <dd className="text-xl font-semibold tracking-tight tabular-nums">
                  {fileSize(data.files.reduce((n, f) => n + f.size, 0))}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border bg-muted/20 px-5 py-4 @min-[680px]:border-t-0 @min-[680px]:border-l">
              <div className="grid gap-2">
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
        <div className="backup-files rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <h2 className="mr-auto text-control font-semibold">Backup history</h2>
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
            <Button variant="ghost" size="icon-sm" aria-label="Refresh backups" onClick={refresh}>
              <RefreshCw />
            </Button>
          </div>
          {data ? (
            rows.length ? (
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
                            className="h-auto max-w-full justify-start gap-3 px-0 py-3 text-left"
                            id={"backup-" + row.id}
                            aria-pressed={open && file?.id === row.id}
                            aria-haspopup={wide ? undefined : "dialog"}
                          >
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/50">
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
                action={
                  query && (
                    <Button variant="secondary" onClick={() => patch({ query: "" })}>
                      Clear search
                    </Button>
                  )
                }
              >
                {query
                  ? "No backups match this search."
                  : "This profile has no backups yet. Create a backup to save your notes and review history."}
              </ResultMessage>
            )
          ) : (
            !loadError && <p role="status">Loading backups…</p>
          )}
        </div>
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
