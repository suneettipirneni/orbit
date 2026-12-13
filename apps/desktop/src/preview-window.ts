import type { PreviewCursor } from "@orbit/contracts";
import type { BrowserWindow } from "electron";
import { createWindow, firstContent } from "./window.ts";

export function previewWindow(onClose: () => void, onChange: (open: boolean) => void) {
  let window: BrowserWindow | undefined;
  return {
    refresh: () => window?.webContents.send("orbit:study-refresh"),
    isOpen: () => !!window,
    async open(workspaceUrl: string, cardId: number, cursor?: PreviewCursor, follow = false) {
      if (follow && !window) return;
      const target = new URL(workspaceUrl);
      target.pathname = "/card-preview/" + cardId;
      if (cursor) {
        target.searchParams.set("set", cursor.token);
        target.searchParams.set("index", String(cursor.index));
        target.searchParams.set("total", String(cursor.total));
      }
      if (!window) {
        window = createWindow("Card preview", 760, 560, target.origin, "preview");
        onChange(true);
        const preview = window;
        preview.webContents.on("before-input-event", (event, input) => {
          const command =
            process.platform === "darwin"
              ? input.meta && !input.control
              : input.control && !input.meta;
          if (
            input.type === "keyDown" &&
            !input.isAutoRepeat &&
            !input.isComposing &&
            command &&
            input.shift &&
            !input.alt &&
            input.key.toLowerCase() === "p"
          ) {
            event.preventDefault();
            preview.close();
          }
        });
        window.on("closed", () => {
          window = undefined;
          onChange(false);
          onClose();
        });
      }
      const viewer = window;
      const ready = !viewer.isVisible() && !follow ? firstContent(viewer) : undefined;
      try {
        await viewer.loadURL(target.href);
      } catch (error) {
        if (ready) void ready();
        throw error;
      }
      // Return from the serialized command before waiting for the renderer's
      // own requests. Slow reads still get a bounded skeleton fallback.
      if (!follow)
        void (ready?.() ?? Promise.resolve()).then(() => {
          if (window !== viewer || viewer.isDestroyed()) return;
          viewer.show();
          viewer.focus();
        });
    },
    close() {
      window?.close();
    },
  };
}
