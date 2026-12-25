import { ipcMain, nativeTheme, type BrowserWindow } from "electron";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

type SidebarAppearance = (
  handle: Buffer,
  mode: typeof nativeTheme.themeSource,
) => string | undefined;

// The macOS workspace has a single native material behind both translucent panels.
function applySidebarAppearance(window: BrowserWindow) {
  if (process.platform !== "darwin" || window.isDestroyed()) return;
  const apply: SidebarAppearance = createRequire(import.meta.url)("../dist/orbit-sidebar.node");
  if (!apply(window.getNativeWindowHandle(), nativeTheme.themeSource))
    console.warn("No native sidebar material found in the workspace window.");
}

function isAppearance(value: unknown): value is typeof nativeTheme.themeSource {
  return value === "dark" || value === "light" || value === "system";
}

// Keep this with app preferences. The local workspace origin changes on each launch.
export async function loadAppearance(userData: string) {
  const path = join(userData, "appearance");
  const saved = await readFile(path, "utf8").catch(() => null);
  nativeTheme.themeSource = isAppearance(saved) ? saved : "light";
  return (window: BrowserWindow, origin: string) => {
    applySidebarAppearance(window);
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
      applySidebarAppearance(window);
      return mode;
    });
    window.once("closed", () => ipcMain.removeHandler("orbit:appearance"));
  };
}
