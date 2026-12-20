// A dropped connection can heal on its own. Repeating the same request
// cannot make an old app read a new format or recover missing history.
// Use one check for both scheduling and the ordinary pending notice. If
// these disagreed, the app could say “Syncing” while waiting for a repair.
//
//   failure                     next action
//   Wi-Fi disappears            retry after a delay
//   server needs an upgrade     check again in a minute
//   app or data needs repair    wait for Retry sync or a new session

import type { RecoveryReason, SyncRecovery, SyncState } from "./types.ts";

/**
 * Copy only the fields that explain a pause. A network page can contain
 * yesterday's pending count. Spreading the whole page into today's local
 * status would make a newly saved grade disappear from the count.
 *
 *   old reply    { pending: 1, serverStorageFull: true, ... }
 *   local read   { pending: 2, ... }
 *   show         { pending: 2, serverStorageFull: true, ... }
 *
 * Each completed exchange replaces the previous reason. A healthy page
 * returns undefined so both the owner and the live view clear the warning.
 */
export function syncRecovery(state: SyncRecovery): RecoveryReason | undefined {
  if (state.accessDenied) return { accessDenied: true };
  if (state.updateRequired) return { updateRequired: state.updateRequired };
  if (state.historyMismatch) return { historyMismatch: true };
  if (state.serverStorageFull) return { serverStorageFull: true };
  if (state.invalidPacket !== undefined) return { invalidPacket: state.invalidPacket };
}

// The session pauses for one reason at a time. Use its priority order
// here too so the suggested repair matches the condition blocking retries.
// Access denial has a separate sign-in control in the host application.
export function recoveryMessage(state: SyncRecovery, channel: "records" | "attachments") {
  const reason = syncRecovery(state);
  if (!reason || reason.accessDenied) return "";
  const media = channel === "attachments";
  const paused = media ? "Attachment sync paused. " : "Sync paused. ";
  if (reason.updateRequired) {
    const target = reason.updateRequired === "app" ? "the app" : "the sync server";
    return "Update " + target + (media ? " to resume attachment sync." : " to resume syncing.");
  }
  if (reason.historyMismatch) {
    return (
      paused +
      (media
        ? "Ask the server owner to restore the matching attachment history before retrying."
        : "The server history differs or older changes have expired. Ask the owner for matching history or a recovery snapshot.")
    );
  }
  if (reason.serverStorageFull)
    return paused + "The server is out of storage. Ask the server owner to make space, then retry.";
  const change = media ? "attachment change" : "encrypted change";
  return (
    paused +
    "This device couldn’t verify " +
    change +
    " " +
    reason.invalidPacket +
    ". Update the app and retry. If it persists, ask the server owner to check the backup."
  );
}

// Count locally saved records even while the server is unavailable.
export function describeSyncUpdate(state: SyncRecovery & Pick<SyncState, "pending">) {
  const action = recoveryMessage(state, "records");
  const { pending } = state;
  if (!action || !pending) return action;
  return (
    action +
    " " +
    (pending === 1 ? "One change" : pending.toLocaleString() + " changes") +
    " saved on this device."
  );
}
