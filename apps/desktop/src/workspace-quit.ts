import { app, ipcMain, type BrowserWindow } from "electron";
import type { startWorkspaceEngine } from "@orbit/collection";
import { quitGuard } from "./quit-guard.ts";

export function installWorkspaceQuit(
  window: BrowserWindow,
  origin: string,
  engine: ReturnType<typeof startWorkspaceEngine>,
  prepare: () => Promise<void>,
  cancel: () => void,
) {
  function isWorkspace(event: Electron.IpcMainEvent) {
    return (
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame
    );
  }
  function canAsk() {
    return (
      !window.isDestroyed() &&
      !window.webContents.isCrashed() &&
      window.webContents.getURL().startsWith(origin + "/")
    );
  }
  function requestQuit() {
    if (!canAsk()) engine.close();
    else void engine.call("quitWorkspace", {}).catch(() => engine.close());
  }
  const guard = quitGuard(
    (ticket) => {
      window.webContents.send("orbit:event", "requestQuit", ticket);
      window.show();
    },
    () => {
      void prepare().then(requestQuit, () => engine.close());
    },
    cancel,
  );

  function ready(event: Electron.IpcMainEvent, value: unknown) {
    if (isWorkspace(event) && typeof value === "boolean") guard.ready(value);
  }
  function respond(event: Electron.IpcMainEvent, id: unknown, accepted: unknown) {
    if (isWorkspace(event)) guard.respond(id, accepted);
  }
  function close(event: Electron.IpcMainEvent) {
    if (isWorkspace(event)) window.close();
  }
  function begin(event: Electron.Event) {
    if (guard.exited) return;
    event.preventDefault();
    guard.begin(canAsk());
  }

  ipcMain.on("orbit:quit-ready", ready);
  ipcMain.on("orbit:quit-response", respond);
  ipcMain.on("orbit:close-workspace", close);
  window.on("close", begin);
  app.on("before-quit", begin);
  window.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) guard.ready(false);
  });
  window.webContents.on("render-process-gone", () => {
    if (guard.pending) engine.close();
  });
  window.on("closed", () => {
    ipcMain.removeListener("orbit:quit-response", respond);
    ipcMain.removeListener("orbit:quit-ready", ready);
    ipcMain.removeListener("orbit:close-workspace", close);
    if (!guard.exited) engine.close();
  });
  return {
    get stopping() {
      return guard.stopping;
    },
    allowExit() {
      guard.allowExit();
      app.removeListener("before-quit", begin);
    },
  };
}
