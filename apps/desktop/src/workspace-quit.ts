import { app, ipcMain, type BrowserWindow } from "electron";
import { randomUUID } from "node:crypto";
import type { startWorkspaceEngine } from "@orbit/collection";

export function installWorkspaceQuit(
  window: BrowserWindow,
  origin: string,
  engine: ReturnType<typeof startWorkspaceEngine>,
  prepare: () => Promise<void>,
  cancel: () => void,
) {
  let stopping = false;
  let awaiting: string | undefined;
  let engineExited = false;
  let guardReady = false;
  function isWorkspace(event: Electron.IpcMainEvent) {
    return (
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame
    );
  }
  function resetGuard() {
    guardReady = false;
    if (awaiting) {
      awaiting = undefined;
      cancel();
    }
  }
  const ready = (event: Electron.IpcMainEvent, value: unknown) => {
    if (!isWorkspace(event) || typeof value !== "boolean") return;
    if (value) guardReady = true;
    else resetGuard();
  };
  ipcMain.on("orbit:quit-ready", ready);
  window.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) resetGuard();
  });
  function begin() {
    if (stopping || awaiting) return;
    if (
      guardReady &&
      !window.isDestroyed() &&
      !window.webContents.isCrashed() &&
      window.webContents.getURL().startsWith(origin + "/")
    ) {
      awaiting = randomUUID();
      window.webContents.send("orbit:event", "requestQuit", awaiting);
      window.show();
      return;
    }
    proceed();
  }
  function proceed() {
    stopping = true;
    void prepare().then(requestQuit, () => engine.close());
  }
  const respond = (event: Electron.IpcMainEvent, id: unknown, accepted: unknown) => {
    if (
      !awaiting ||
      id !== awaiting ||
      typeof accepted !== "boolean" ||
      window.isDestroyed() ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame
    )
      return;
    awaiting = undefined;
    if (accepted) proceed();
    else cancel();
  };
  ipcMain.on("orbit:quit-response", respond);
  function requestQuit() {
    if (
      window.isDestroyed() ||
      window.webContents.isCrashed() ||
      !window.webContents.getURL().startsWith(origin + "/")
    )
      engine.close();
    else void engine.call("quitWorkspace", {}).catch(() => engine.close());
  }
  ipcMain.on("orbit:close-workspace", (event) => {
    if (
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame
    )
      window.close();
  });
  window.on("close", (event) => {
    if (!engineExited) {
      event.preventDefault();
      begin();
    }
  });
  app.on("before-quit", (event) => {
    if (!engineExited) {
      event.preventDefault();
      begin();
    }
  });
  window.webContents.on("render-process-gone", () => {
    if (stopping || awaiting) engine.close();
  });
  window.on("closed", () => {
    ipcMain.removeListener("orbit:quit-response", respond);
    ipcMain.removeListener("orbit:quit-ready", ready);
    if (!engineExited) engine.close();
  });
  return {
    get stopping() {
      return stopping;
    },
    allowExit() {
      engineExited = true;
    },
  };
}
