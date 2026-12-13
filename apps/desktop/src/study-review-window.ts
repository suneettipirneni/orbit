import type { BrowserWindow } from "electron";
import { createWindow, firstContent } from "./window.ts";

export function studyReviewWindow(workspaceUrl: string, dismiss: (id: string) => void) {
  let current: { window: BrowserWindow; id: string } | undefined;
  function close() {
    const window = current?.window;
    current = undefined;
    window?.destroy();
  }
  function focus() {
    if (!current) return;
    if (current.window.isMinimized()) current.window.restore();
    current.window.show();
    current.window.focus();
  }
  return {
    close,
    focus,
    bounds: () => current?.window.getBounds(),
    refresh: () => current?.window.webContents.send("orbit:study-refresh"),
    async open(id: string, deck: string) {
      if (current?.id === id) return focus();
      close();
      const url = new URL(workspaceUrl);
      url.pathname = "/study-review";
      url.searchParams.set("id", id);
      const window = createWindow(deck + " — Review", 820, 620, url.origin, "study");
      current = { window, id };
      window.on("blur", () => window.webContents.send("orbit:study-blur"));
      window.on("closed", () => {
        if (current?.window !== window) return;
        current = undefined;
        dismiss(id);
      });
      window.webContents.on("render-process-gone", () => window.destroy());
      try {
        const content = firstContent(window);
        await window.loadURL(url.href);
        // Let the serialized start action finish so the queue can deliver the first card.
        void content().then(() => {
          if (current?.window === window) focus();
        });
      } catch (error) {
        if (current?.window === window) window.destroy();
        throw error;
      }
    },
  };
}
