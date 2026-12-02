import { utilityProcess } from "electron";
import type { CollectionProcess, ProfileSource } from "@orbit/collection";
import { fileURLToPath } from "node:url";

export function startDesktopCollection(source: ProfileSource): CollectionProcess {
  // Keep Anki's bundled SQLite and Electron's node:sqlite in separate processes.
  // Independent copies of SQLite cannot coordinate POSIX locks within one process.
  const child = utilityProcess.fork(
    fileURLToPath(import.meta.resolve("@orbit/collection/process")),
    [JSON.stringify(source)],
    {
      serviceName: "Orbit Collection",
      stdio: "inherit",
      execArgv: [],
    },
  );
  return {
    send: (message) => child.postMessage(message),
    onMessage: (listener) => child.on("message", listener),
    onError: (listener) =>
      child.on("error", (type, location) => listener(Error(type + " at " + location))),
    onExit: (listener) => child.once("exit", listener),
  };
}
