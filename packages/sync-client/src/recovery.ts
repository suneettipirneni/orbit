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

export function needsRecovery(state: SyncRecovery) {
  return Boolean(
    state.accessDenied ||
    state.updateRequired ||
    state.historyMismatch ||
    state.invalidPacket !== undefined,
  );
}

// Both native shells and the web workspace use the same status selector.
// Access revocation has its own controls. Other pauses share this notice.
// Keep the count live as the person studies while the server is repaired.
export function describeSyncUpdate({
  updateRequired,
  historyMismatch,
  invalidPacket,
  pending,
}: Pick<SyncState, "historyMismatch" | "updateRequired" | "invalidPacket" | "pending">) {
  if (!updateRequired && !historyMismatch && !invalidPacket) return "";
  const target = updateRequired === "app" ? "Orbit" : "the Orbit Sync server";
  const action = invalidPacket
    ? "Sync paused. Orbit couldn’t verify encrypted change " +
      invalidPacket +
      ". Update Orbit and retry. If it persists, ask the server owner to check the backup."
    : historyMismatch
      ? "Sync paused. The server history differs from this device. Ask the server owner to restore the matching history before retrying."
      : "Update " + target + " to resume syncing.";
  if (!pending) return action;
  return (
    action +
    " " +
    (pending === 1 ? "One change" : pending.toLocaleString() + " changes") +
    " saved on this device."
  );
}
