import { app, BrowserWindow } from "electron";
import { join } from "node:path";
import { root } from "@orbit/collection";

export async function showStartupError(title: string, reason: unknown) {
  const message = reason instanceof Error ? reason.message : String(reason);
  console.error(title, message);
  const window = new BrowserWindow({
    title,
    width: 460,
    height: 260,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.once("closed", () => app.quit());
  try {
    await window.loadFile(join(root, "apps/web/dist/desktop-error.html"), {
      query: { title, message },
    });
    window.show();
  } catch (error) {
    console.error(error);
    window.destroy();
  }
}
