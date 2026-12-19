import { app, dialog, ipcMain, MenuItem, type BrowserWindow } from "electron";
import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { keyFile, stageUpdate } from "./install.ts";
import { latest } from "./release.ts";

export function desktopUpdates(window: BrowserWindow, origin: string, busy: () => boolean) {
  const version = app.getVersion();
  const installed = resolve(process.resourcesPath, "../..");
  const cache = join(app.getPath("userData"), "updates");
  const key =
    app.isPackaged && process.platform === "darwin" && process.arch === "arm64"
      ? readFile(join(process.resourcesPath, keyFile), "utf8").catch(() => null)
      : Promise.resolve(null);
  let ready: Awaited<ReturnType<typeof stageUpdate>> | undefined;
  let requested = false;
  let checking = false;
  let manual = false;
  let target = "";
  const item = new MenuItem({
    label: "Check for Updates…",
    click: () => {
      if (ready) restart();
      else void check(true);
    },
  });

  function notify(message: string, detail: string) {
    if (!window.isDestroyed()) void dialog.showMessageBox(window, { message, detail });
  }
  function publish() {
    if (!window.isDestroyed()) window.webContents.send("orbit:update-ready", target);
  }
  function restart() {
    if (!ready || requested || busy()) return;
    requested = true;
    app.quit();
  }
  window.webContents.on("did-finish-load", publish);
  ipcMain.on("orbit:update-restart", (event) => {
    if (
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame &&
      new URL(event.senderFrame.url).origin === origin
    )
      restart();
  });

  async function check(interactive: boolean) {
    if (ready || busy()) return;
    if (interactive && !manual) window.setProgressBar(2);
    manual ||= interactive;
    if (checking) return;
    checking = true;
    item.label = "Checking for Updates…";
    try {
      const publicKey = await key;
      if (!publicKey || installed.startsWith(cache + "/")) {
        if (manual)
          notify(
            "Updates unavailable",
            "Install an official Apple silicon release of Orbit to receive automatic updates.",
          );
        return;
      }
      const release = await latest(publicKey, version);
      if (!release) {
        await rm(cache, { recursive: true, force: true });
        if (manual) notify("Orbit is up to date", "You’re running Orbit " + version + ".");
        return;
      }
      item.label = "Downloading Orbit " + release.version + "…";
      ready = await stageUpdate(installed, cache, release, publicKey, (percent) => {
        if (manual && !window.isDestroyed()) window.setProgressBar(percent / 100);
        item.label =
          percent === 100 ? "Verifying Update…" : "Downloading Update (" + percent + "%)…";
      });
      target = release.version;
      publish();
    } catch (error) {
      console.warn("Orbit update failed", error);
      if (manual)
        notify(
          "Couldn’t update Orbit",
          "Check your connection and make sure Orbit is in a writable Applications folder, then try again.",
        );
    } finally {
      if (manual && !window.isDestroyed()) window.setProgressBar(-1);
      checking = manual = false;
      item.label = ready ? "Restart to Update to " + target : "Check for Updates…";
    }
  }
  if (app.isPackaged) {
    const initial = setTimeout(() => void check(false), 15000);
    const interval = setInterval(() => void check(false), 4 * 60 * 60_000);
    window.once("closed", () => {
      clearTimeout(initial);
      clearInterval(interval);
    });
  }
  return {
    item,
    cancel() {
      requested = false;
    },
    async closed(code: number) {
      if (!requested || !ready || code !== 0) return;
      try {
        await ready(() => app.relaunch({ execPath: join(installed, "Contents/MacOS/Orbit") }));
      } catch (error) {
        console.warn("Orbit installation failed", error);
        await dialog.showMessageBox({
          message: "Orbit couldn’t install the update",
          detail: "Reopen Orbit from Applications and try again.",
        });
      }
    },
  };
}
