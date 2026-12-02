import type { BrowserWindow } from "electron";

export function desktopNotice(window: BrowserWindow, title: string, error: unknown) {
  if (window.isDestroyed()) return;
  const message = error instanceof Error ? error.message : String(error);
  window.webContents.send("orbit:event", "notice", { title, message });
  window.show();
}
