import { desktopNotice } from "./desktop-notice.ts";
import { app, MenuItem, type BrowserWindow, type Menu } from "electron";
import type { CollectionHistoryState, Commands } from "@orbit/contracts";

type HistoryAction = Commands["applyCollectionHistory"]["input"];
const directions = ["undo", "redo"] as const;
const defaults = { undo: "Undo Collection Change", redo: "Redo Collection Change" };

export function installCollectionHistory(
  menu: Menu,
  window: BrowserWindow,
  apply: (action: HistoryAction) => Promise<null>,
) {
  let state: CollectionHistoryState | null = null;
  let pending = false;
  let workspaceActive = true;
  function update() {
    for (const direction of directions) {
      const item = menu.getMenuItemById("collection-" + direction)!;
      item.label = state?.[direction] ?? defaults[direction];
      item.enabled = !!state?.[direction] && !pending && window.isVisible() && workspaceActive;
    }
  }
  async function invoke(direction: HistoryAction["direction"]) {
    if (!state?.[direction] || pending || !workspaceActive || !window.isVisible()) return;
    const { ticket } = state;
    pending = true;
    update();
    try {
      await apply({ ticket, direction });
      if (state?.ticket === ticket) state = null;
    } catch (error) {
      desktopNotice(window, "Collection history", error);
    } finally {
      pending = false;
      if (!window.isDestroyed()) update();
    }
  }
  let position = menu.items.findIndex((item) => item.role === "redo") + 1;
  menu.insert(position++, new MenuItem({ type: "separator" }));
  for (const direction of directions) {
    menu.insert(
      position++,
      new MenuItem({
        id: "collection-" + direction,
        label: defaults[direction],
        accelerator:
          direction === "undo" ? "CommandOrControl+Alt+Z" : "CommandOrControl+Alt+Shift+Z",
        enabled: false,
        click: () => void invoke(direction),
      }),
    );
  }
  app.on("browser-window-focus", (_event, focused) => {
    workspaceActive = focused === window;
    if (!window.isDestroyed()) update();
  });
  window.on("show", update);
  window.on("hide", update);
  return (next: CollectionHistoryState | null) => {
    state = next;
    update();
  };
}
