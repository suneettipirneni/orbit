// A dropped connection can heal on its own. Repeating the same request
// cannot make an old app read a new format or recover missing history.
// Use one check for both scheduling and the ordinary pending notice. If
// these disagreed, the app could say “Syncing” while waiting for a repair.
//
//   failure                     next action
//   Wi-Fi disappears            retry after a delay
//   server needs an upgrade     check again in a minute
//   app or data needs repair    wait for Retry sync or a new session

import type { SyncRecovery, SyncState } from "./types.ts";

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
export function syncRecovery(state: SyncRecovery): SyncRecovery | undefined {
  if (state.accessDenied) return { accessDenied: true };
  if (state.updateRequired) return { updateRequired: state.updateRequired };
  if (state.historyMismatch) return { historyMismatch: true };
  if (state.serverStorageFull) return { serverStorageFull: true };
  if (state.invalidPacket !== undefined) return { invalidPacket: state.invalidPacket };
}

// Both native shells and the web workspace use the same status selector.
// Access revocation has its own controls. Other pauses share this notice.
// Keep the count live as the person studies while the server is repaired.
export function describeSyncUpdate({
  updateRequired,
  historyMismatch,
  invalidPacket,
  serverStorageFull,
  pending,
}: Pick<
  SyncState,
  "historyMismatch" | "updateRequired" | "invalidPacket" | "serverStorageFull" | "pending"
>) {
  let action: string;
  if (serverStorageFull) {
    action =
      "Sync paused. The server is out of storage. Ask the server owner to make space, then retry.";
  } else if (invalidPacket) {
    action =
      "Sync paused. Orbit couldn’t verify encrypted change " +
      invalidPacket +
      ". Update Orbit and retry. If it persists, ask the server owner to check the backup.";
  } else if (historyMismatch) {
    action =
      "Sync paused. The server history differs or older changes have expired. Ask the owner for matching history or a recovery snapshot.";
  } else if (updateRequired) {
    const target = updateRequired === "app" ? "Orbit" : "the Orbit Sync server";
    action = "Update " + target + " to resume syncing.";
  } else return "";
  if (!pending) return action;
  return (
    action +
    " " +
    (pending === 1 ? "One change" : pending.toLocaleString() + " changes") +
    " saved on this device."
  );
}
