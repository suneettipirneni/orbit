import type { ReviewCardPosition } from "@orbit/contracts";
import type { BrowserWindow } from "electron";
import { createWindow } from "./window.ts";

export function reviewInfoWindows(workspaceUrl: string) {
  const windows = new Map<ReviewCardPosition, BrowserWindow>();
  return {
    async open(position: ReviewCardPosition) {
      const existing = windows.get(position);
      if (existing) {
        if (existing.isMinimized()) existing.restore();
        if (existing.isVisible()) existing.focus();
        return;
      }
      const url = new URL(workspaceUrl);
      url.pathname = "/review-info/" + position;
      const title = position === "current" ? "Current card info" : "Previous card info";
      const window = createWindow(title, 720, 620, url.origin, "study");
      windows.set(position, window);
      window.once("closed", () => windows.delete(position));
      try {
        await window.loadURL(url.href);
        if (!window.isDestroyed()) {
          window.show();
          window.focus();
        }
      } catch (error) {
        if (!window.isDestroyed()) {
          window.destroy();
          throw error;
        }
      }
    },
    refresh() {
      for (const window of windows.values()) window.webContents.send("orbit:study-refresh");
    },
    close() {
      for (const window of windows.values()) window.destroy();
    },
  };
}
