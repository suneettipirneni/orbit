import type { RouteContext, RouteResult } from "./route-context.ts";
import { validBackupSettings } from "@orbit/contracts";
import { validOperationTicket } from "./operation-ticket.ts";
import { inspectProfileBackup } from "./inspect-backup.ts";
import { listProfileBackups } from "./profile-backups.ts";

export function routeMaintenance(
  { call, reads, batch, desktop }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "checkFields") return reads.current(batch.checkFields);
  if (
    command === "findDuplicates" &&
    typeof input?.field === "string" &&
    (input.query === undefined || typeof input.query === "string")
  ) {
    const { field } = input;
    const query = input.query?.trim();
    return reads.current(
      async (path) => {
        const ids = query
          ? await call("browserMatchIds", { query, mode: "notes", scope: "all" })
          : undefined;
        return batch.findDuplicates(path, field, ids);
      },
      query ? { includeRevision: true } : {},
    );
  }
  if (!desktop) return;
  if (
    command === "mediaCheck" ||
    command === "restoreMediaTrash" ||
    command === "repairDatabase" ||
    command === "emptyCardCheck"
  )
    return call(command, {});
  if (
    command === "deleteEmptyCards" &&
    validOperationTicket(input?.ticket) &&
    typeof input.keepNotes === "boolean"
  )
    return call(command, { ticket: input.ticket, keepNotes: input.keepNotes });
  if (command === "undoEmptyCardCleanup" && validOperationTicket(input?.ticket))
    return call(command, { ticket: input.ticket });
  if (
    command === "trashUnused" &&
    Array.isArray(input?.ids) &&
    input.ids.length &&
    input.ids.every((id: unknown) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id))
  )
    return call(command, { ids: input.ids });
  if (command === "listBackups") return listProfileBackups(call);
  if (command === "createBackup" || command === "backupFolder") return call(command, {});
  if (
    command === "saveBackupSettings" &&
    typeof input?.profile === "string" &&
    validBackupSettings(input.previous) &&
    validBackupSettings(input.settings)
  )
    return call(command, {
      profile: input.profile,
      settings: input.settings,
      previous: input.previous,
    });
  if (
    (command === "inspectBackup" || command === "restoreBackup") &&
    typeof input?.id === "string" &&
    /^[a-f0-9]{64}$/.test(input.id)
  )
    return command === "inspectBackup"
      ? inspectProfileBackup(call, input.id)
      : call("restoreBackup", { id: input.id });
}
