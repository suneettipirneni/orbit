import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
import { Badge } from "@orbit/ui/components/ui/badge";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { useState } from "react";
import { FolderOpen, History, X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import type { BackupFile, CollectionCounts } from "@orbit/contracts";
import { request } from "../../lib/api";
import { dateTime, fileSize } from "./format";

const inspect = (id: string, signal?: AbortSignal) => request("inspectBackup", { id }, signal);
interface BackupPanelProps {
  /** File selected for this operation. */
  file: BackupFile;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Value in effect when this snapshot was taken. */
  current: CollectionCounts;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Dismisses the current surface. */
  close: () => void;
}

export function BackupPanel({ file, profile, current, wide, close }: BackupPanelProps) {
  const { source: read, data: fields, error } = useAsyncRead(inspect, file.id, 0);
  const { pending: busy, run: execute } = useButtonAction();
  const [failure, setFailure] = useState("");
  function act(action: "restoreBackup" | "backupFolder") {
    return execute(async (signal) => {
      setFailure("");
      try {
        if (action === "restoreBackup") await request(action, { id: file.id }, signal);
        else await request(action, {}, signal);
      } catch (e) {
        setFailure((e as Error).message);
      }
    });
  }
  const returnFocus = () => document.getElementById("backup-" + file.id);
  return (
    <DetailDrawer
      inline={wide}
      open
      title={dateTime(file.modified)}
      description={file.name}
      onOpenChange={(open) => {
        if (!open) {
          close();
          if (wide) returnFocus()?.focus();
        }
      }}
      returnFocus={returnFocus}
      closeIcon={<X />}
      actions={
        <>
          <Button
            variant="outline"
            aria-label="Restore backup…"
            disabled={!fields || busy}
            action={() => act("restoreBackup")}
          >
            <History />
            Restore…
          </Button>
          <Button variant="outline" disabled={busy} action={() => act("backupFolder")}>
            <FolderOpen />
            Open folder
          </Button>
        </>
      }
    >
      <section className="backup-properties">
        <h3>Backup details</h3>
        <dl>
          <div>
            <dt>Profile</dt>
            <dd>{profile}</dd>
          </div>
          <div>
            <dt>File size</dt>
            <dd>{fileSize(file.size)}</dd>
          </div>
          {fields && (
            <div>
              <dt>Media files</dt>
              <dd>{fields.mediaFiles.toLocaleString()}</dd>
            </div>
          )}
        </dl>
      </section>
      <section className="session">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3>Restore comparison</h3>
          {fields &&
            (["decks", "notes", "cards", "reviews"] as const).every(
              (key) => current[key] === fields.counts[key],
            ) && <Badge variant="secondary">Same item counts</Badge>}
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          <Read
            source={read}
            fallback={<SkeletonRows aria-label="Reading backup" rows={2} />}
            failure={() => null}
          >
            {(fields) => (
              <Table aria-label="Restore comparison" className="backup-comparison">
                <TableHeader>
                  <TableRow>
                    <TableHead>Collection</TableHead>
                    <TableHead className="text-right">Current</TableHead>
                    <TableHead className="text-right">Backup</TableHead>
                    <TableHead className="text-right">Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(["decks", "notes", "cards", "reviews"] as const).map((k) => (
                    <TableRow key={k}>
                      <TableHead scope="row">{k}</TableHead>
                      <TableCell data-numeric>{current[k].toLocaleString()}</TableCell>
                      <TableCell data-numeric>{fields.counts[k].toLocaleString()}</TableCell>
                      <TableCell data-numeric className="text-muted-foreground">
                        {fields.counts[k] === current[k]
                          ? "—"
                          : (fields.counts[k] > current[k] ? "+" : "") +
                            (fields.counts[k] - current[k]).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Read>
        )}
      </section>
      {failure && (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
