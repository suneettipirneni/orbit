import { ipcMain, nativeTheme, type BrowserWindow } from "electron";
import { readFile, writeFile, rename } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

function isAppearance(value: unknown): value is typeof nativeTheme.themeSource {
  return value === "dark" || value === "light" || value === "system";
}

// Keep this with app preferences. The local workspace origin changes on each launch.
export async function loadAppearance(userData: string) {
  const path = join(userData, "appearance");
  const saved = await readFile(path, "utf8").catch(() => null);
  nativeTheme.themeSource = isAppearance(saved) ? saved : "dark";
  return (window: BrowserWindow, origin: string) => {
    ipcMain.handle("orbit:appearance", async (event, mode: unknown) => {
      if (
        event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin
      )
        throw Error("Only the workspace can change appearance.");
      if (mode === undefined) return nativeTheme.themeSource;
      if (!isAppearance(mode)) throw Error("Invalid appearance.");
      const temporary = path + "." + randomUUID();
      await writeFile(temporary, mode, { mode: 0o600, flag: "wx" });
      await rename(temporary, path);
      nativeTheme.themeSource = mode;
      return mode;
    });
    window.once("closed", () => ipcMain.removeHandler("orbit:appearance"));
  };
}
