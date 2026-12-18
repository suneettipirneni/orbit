// One open profile has one owner, even when many tabs request work.
// Use a marker outside the collection and its media directory. Otherwise
// a pause could be uploaded to the very peers that should keep syncing.
//
//   tab A writes pause --> owner saves marker --> tab B learns by broadcast
//                                |
//   tab B asks early ------------+--> refuse here, before opening a socket
//
// The worker serializes these short operations with admission of a page.
// An already submitted page may have reached the relay. Its receipt still
// belongs to the local outbox until replay, regardless of this setting.

import { closeSync, lstatSync, openSync, unlinkSync } from "node:fs";

export function transferPause(path: string, interrupt: () => void) {
  let paused: boolean | undefined;
  function read() {
    // Only a missing file means "running". Preserve permission errors so
    // a profile on an unreadable volume cannot silently start uploading.
    return (paused ??= lstatSync(path, { throwIfNoEntry: false }) !== undefined);
  }
  function write(value: boolean) {
    if (typeof value !== "boolean") throw Error("Invalid sync preference.");
    if (read() === value) return value;
    if (value) closeSync(openSync(path, "wx", 0o600));
    else unlinkSync(path);
    paused = value;
    if (paused) interrupt();
    return value;
  }
  return { read, write };
}
