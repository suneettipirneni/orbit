import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { root } from "@orbit/collection";

export function clozeExecutable() {
  if (
    process.platform !== "darwin" ||
    process.arch !== "arm64" ||
    parseInt(process.getSystemVersion(), 10) < 26
  )
    return;
  const path = app.isPackaged
    ? join(process.resourcesPath, "../Helpers/OrbitCloze")
    : join(root, "apps/desktop/dist/helpers/OrbitCloze");
  return existsSync(path) ? path : undefined;
}

export function installClozeSuggestion(window: BrowserWindow, origin: string, executable?: string) {
  let active: { id: string; controller: AbortController } | undefined;
  function cancel() {
    active?.controller.abort();
    active = undefined;
  }
  if (!executable) return cancel;
  function trusted(event: IpcMainInvokeEvent) {
    return (
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame &&
      event.senderFrame?.url.split("#")[0] === origin + "/"
    );
  }
  ipcMain.handle("orbit:cloze-suggest", async (event, id: unknown, text: unknown) => {
    if (
      !trusted(event) ||
      typeof id !== "string" ||
      id.length > 64 ||
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 1600
    )
      return { error: "Select up to 1,600 characters in a cloze field." };
    cancel();
    const controller = new AbortController();
    active = { id, controller };
    try {
      return await new Promise<{ answer: string } | { error: string }>((resolve) => {
        const child = execFile(
          executable,
          [],
          { signal: controller.signal, timeout: 60000, maxBuffer: 32768, encoding: "utf8" },
          (error, stdout) => {
            if (!error) {
              try {
                const reply = JSON.parse(stdout);
                if (typeof reply.answer === "string") return resolve({ answer: reply.answer });
                if (typeof reply.error === "string") return resolve({ error: reply.error });
              } catch {
                /* A stopped helper may have produced an incomplete response. */
              }
            }
            resolve({
              error: "The local model did not finish. Try again or choose an answer yourself.",
            });
          },
        );
        child.stdin?.on("error", () => {
          /* The helper may exit before reading input. */
        });
        child.stdin?.end(JSON.stringify({ text }));
      });
    } finally {
      if (active?.id === id && active.controller === controller) active = undefined;
    }
  });
  ipcMain.handle("orbit:cloze-cancel", (event, id) => {
    if (trusted(event) && active?.id === id) cancel();
  });
  window.webContents.on("render-process-gone", cancel);
  window.webContents.on("did-navigate", cancel);
  window.on("closed", () => {
    cancel();
    ipcMain.removeHandler("orbit:cloze-suggest");
    ipcMain.removeHandler("orbit:cloze-cancel");
  });
  return cancel;
}
