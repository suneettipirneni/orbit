import { ipcMain, shell, utilityProcess, type BrowserWindow } from "electron";
import { fileURLToPath } from "node:url";
import type { ProfileOperation } from "@orbit/contracts";
import { profileStore } from "./profile-store.ts";

function initialize(database: string) {
  return new Promise<void>((resolve, reject) => {
    const child = utilityProcess.fork(
      fileURLToPath(new URL("./profile-initialize.ts", import.meta.url)),
      [database],
      { serviceName: "Orbit Profile Setup", stdio: "inherit", execArgv: [] },
    );
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(Error("Could not initialize the new collection.")),
    );
    child.once("error", () => reject(Error("Profile setup could not start.")));
  });
}

export function installProfileControls(
  window: BrowserWindow,
  origin: string,
  base: string,
  active: string,
  transition: {
    select: (name: string) => Promise<void>;
    defer: (operation: () => Promise<string>) => void;
    readonly pending: boolean;
  },
) {
  let collectionClosed = false;
  let closing = false;
  const store = profileStore(
    base,
    () => (collectionClosed ? "" : active),
    initialize,
    (path) => shell.trashItem(path),
  );
  ipcMain.handle("orbit:profiles", async (event, input: ProfileOperation) => {
    if (
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      new URL(event.senderFrame.url).origin !== origin
    )
      throw Error("Profile controls are available only in the workspace.");
    if (!input || typeof input.action !== "string") throw Error("Invalid profile operation.");
    if (input.action !== "list" && (closing || transition.pending))
      throw Error("The workspace is closing. Finish or cancel that operation first.");
    if (input.action !== "list" && (typeof input.name !== "string" || !input.name))
      throw Error("Choose a profile.");
    switch (input.action) {
      case "list":
        break;
      case "create":
        await store.create(input.name);
        break;
      case "rename":
        if (typeof input.next !== "string") throw Error("Enter a new profile name.");
        if (input.name === active) {
          const next = await store.validateDestination(input.next);
          transition.defer(() => store.rename(active, next));
        } else await store.rename(input.name, input.next);
        break;
      case "remove":
        if (input.name === active) {
          const next = (await store.list()).find((name) => name !== active);
          if (!next) throw Error("Create another profile before removing this one.");
          transition.defer(async () => {
            await store.remove(active);
            return next;
          });
        } else await store.remove(input.name);
        break;
      case "switch":
        if (!(await store.list()).includes(input.name))
          throw Error("This profile is no longer available.");
        await transition.select(input.name);
        break;
      default:
        throw Error("Unknown profile operation.");
    }
    return { active, names: await store.list() };
  });
  window.once("closed", () => ipcMain.removeHandler("orbit:profiles"));
  return {
    async prepareQuit() {
      closing = true;
      await store.idle();
    },
    collectionClosed() {
      collectionClosed = true;
    },
  };
}
