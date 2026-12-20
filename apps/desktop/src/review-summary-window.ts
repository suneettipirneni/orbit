import type { BrowserWindow, Rectangle } from "electron";
import { createWindow } from "./window.ts";

export interface SummaryWindowRequest {
  /** Identifier for this summary window request. */
  id: string;
  /** Heading shown to the user. */
  title: string;
  /** Region available for positioning. */
  bounds: Rectangle;
}

export function reviewSummaryWindow(
  workspaceUrl: string,
  end: (id: string) => Promise<unknown>,
  report: (error: unknown) => void,
) {
  let current: BrowserWindow | undefined;
  function close() {
    const window = current;
    current = undefined;
    window?.destroy();
  }
  return {
    close,
    refresh() {
      current?.webContents.send("orbit:study-refresh");
    },
    async open({ id, title, bounds }: SummaryWindowRequest) {
      close();
      const url = new URL(workspaceUrl);
      url.pathname = "/review-summary";
      const window = createWindow(title, bounds.width, bounds.height, url.origin, "study");
      current = window;
      window.setBounds(bounds);
      let closing = false;
      async function requestClose() {
        if (closing || current !== window) return;
        closing = true;
        try {
          await end(id);
        } catch (error) {
          closing = false;
          if (current === window) report(error);
        }
      }
      window.on("close", (event) => {
        if (current === window) {
          event.preventDefault();
          void requestClose();
        }
      });
      window.on("closed", () => {
        if (current !== window) return;
        current = undefined;
        if (!closing) void end(id).catch(report);
      });
      window.webContents.on("render-process-gone", () => void requestClose());
      try {
        await window.loadURL(url.href);
        if (current === window) {
          window.show();
          window.focus();
        }
      } catch (error) {
        if (current === window) {
          report(error);
          await requestClose();
        }
      }
    },
  };
}
