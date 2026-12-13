import type { PreparedStudyTurn } from "@orbit/contracts";
import type { BrowserWindow } from "electron";
import { createWindow, firstContent } from "./window.ts";

export function studyReviewWindow(workspaceUrl: string, dismiss: (id: string) => void) {
  let current: { window: BrowserWindow; id: string } | undefined;
  let standby: ReturnType<typeof create> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function create(id?: string) {
    const url = new URL(workspaceUrl);
    url.pathname = "/study-review";
    if (id) url.searchParams.set("id", id);
    const window = createWindow("Review", 820, 620, url.origin, "study");
    window.on("blur", () => window.webContents.send("orbit:study-blur"));
    window.on("closed", () => {
      if (standby?.window === window) standby = undefined;
      if (current?.window !== window) return;
      const { id } = current;
      current = undefined;
      dismiss(id);
    });
    window.webContents.on("render-process-gone", () => window.destroy());
    return { window, content: firstContent(window), loaded: window.loadURL(url.href) };
  }

  function discard() {
    clearTimeout(expiry);
    standby?.window.destroy();
    standby = undefined;
  }
  function prepare() {
    if (current) return;
    if (standby) {
      expiry?.refresh();
      return;
    }
    // One empty renderer for a short-lived Study intent. No deck, session,
    // queue or presentation is associated with this window yet.
    const slot = create();
    standby = slot;
    expiry = setTimeout(discard, 15000);
    void slot.loaded.catch(() => {
      if (standby === slot) discard();
    });
  }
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
    prepare,
    discard,
    close,
    focus,
    bounds: () => current?.window.getBounds(),
    refresh: (next?: PreparedStudyTurn) =>
      current?.window.webContents.send("orbit:study-refresh", next),
    async open(id: string, deck: string) {
      if (current?.id === id) return focus();
      close();
      clearTimeout(expiry);
      const prepared = standby;
      standby = undefined;
      const { window, content, loaded } = prepared ?? create(id);
      current = { window, id };
      window.setTitle(deck + " — Review");
      try {
        await loaded;
        if (current?.window !== window) return;
        if (prepared) window.webContents.send("orbit:study-start", id);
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
