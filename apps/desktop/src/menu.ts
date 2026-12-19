import { browserGoMenu, bindBrowserGoMenu } from "./browser-go-menu.ts";
import type { ReviewCardPosition } from "@orbit/contracts";
import { browserActionShortcuts } from "@orbit/contracts";
import { installCollectionHistory } from "./collection-history-menu.ts";
import {
  app,
  ipcMain,
  Menu,
  type BrowserWindow,
  type MenuItem,
  type MenuItemConstructorOptions,
} from "electron";

const views = [
  ["Card Browser", "browse", "CommandOrControl+Shift+B"],
  ["Note Types and Templates", "noteTypes"],
  ["Manage Fields…", "fields"],
  ["Collection Media", "collectionMedia"],
  ["Collection Tools…", "collectionTools"],
  ["Import…", "import"],
  ["Export…", "export"],
  ["Backups…", "backups"],
  ["Sync…", "sync"],
  ["Saved Searches…", "savedSearches"],
  ["Statistics", "statistics"],
  ["New Filtered Deck…", "filteredDeck", "CommandOrControl+G"],
  ["New Deck…", "newDeck", "CommandOrControl+Shift+N"],
  ["Add Note…", "addNote", "CommandOrControl+N"],
  ["Study Selected Deck", "study", "CommandOrControl+Return"],
];
const contextActions = [
  ["Deck Options…", "open-deck-options"],
  ["Daily Limits…", "open-daily-limits"],
  ["Custom Study…", "open-custom-study"],
  ["Organize Selected Deck…", "open-organize-deck"],
  ["Delete Selected Deck…", "open-delete-deck"],
  ["Select All Search Results", "select-search-matches"],
  ["Select Notes", "browser-select-notes"],
  ["Invert Browser Selection", "browser-invert-selection"],
  ["Switch Cards / Notes", "browser-toggle-mode"],
  ["Browser Card Info", "browser-card-info"],
  ["Preview Cards", "browser-preview"],
  ["Toggle Note Mark", "toggle-note-mark"],
  ["Toggle Card Suspension", "browser-toggle-suspend"],
  ["Toggle Card Bury", "browser-toggle-bury"],
  ...Array.from({ length: 7 }, (_, index) => [
    "Toggle Flag " + (index + 1),
    "browser-toggle-flag-" + (index + 1),
  ]),
  ["Create Copy of Note…", "create-note-copy"],
  ["Change Note Type…", "open-change-note-type"],
  ["Export Selection…", "export-selection"],
  ["Edit Selected Tags…", "open-batch-tags"],
  ["Schedule Selected Cards…", "open-schedule"],
  ["Reposition Selected Cards…", "open-schedule-reposition"],
  ["Reset Selected Cards to New…", "open-schedule-reset"],
  ["Grade Selected Cards Now…", "open-schedule-grade"],
  ["Remove Selected Tags…", "open-remove-tags"],
  ["Change Selected Cards’ Deck…", "open-card-move"],
  ["Find and Replace…", "open-replace"],
  ["Find Duplicates…", "find-duplicates"],
  ["Manage Tags…", "manage-tags"],
  ["Delete Selected Notes…", "open-delete-notes"],
];
export function installMenu(
  window: BrowserWindow,
  native: (action: "profiles") => void,
  applyHistory: Parameters<typeof installCollectionHistory>[2],
  studyAction: (command: "endStudySession" | "editReviewNote", id: string) => void,
  openInfo: (position: ReviewCardPosition) => void,
  updateItem: MenuItem,
) {
  let sessionId: string | null = null;
  function openWorkspaceView(name: string, detail?: { second: boolean }) {
    window.show();
    window.focus();
    window.webContents.send("orbit:event", name, detail);
  }
  const workspace: MenuItemConstructorOptions[] = views.map(([label, name, accelerator]) => ({
    label,
    accelerator,
    click: (_item, _window, event) =>
      openWorkspaceView(name, name === "filteredDeck" ? { second: !!event?.altKey } : undefined),
  }));
  workspace.push(
    {
      id: "edit-review-note",
      label: "Edit Current Review Note…",
      enabled: false,
      click: () => {
        if (sessionId) studyAction("editReviewNote", sessionId);
      },
    },
    ...(["current", "previous"] as const).map((position) => ({
      id: "review-info-" + position,
      label: position === "current" ? "Current Card Info" : "Previous Card Info",
      enabled: false,
      click: () => {
        if (sessionId) openInfo(position);
      },
    })),
    {
      id: "end-study",
      label: "End Study Session",
      enabled: false,
      click: () => {
        if (sessionId) studyAction("endStudySession", sessionId);
      },
    },
    { type: "separator" },
    ...contextActions.map(([label, id, accelerator]) => ({
      accelerator:
        accelerator ??
        browserActionShortcuts.find((binding) => binding.command === id)?.accelerator,
      label,
      id,
      enabled: false,
      click: () => {
        window.focus();
        window.webContents.send("orbit:command", id);
      },
    })),
  );
  const entries: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        { label: "Import…", click: () => openWorkspaceView("import") },
        { label: "Export…", click: () => openWorkspaceView("export") },
        { type: "separator" },
        { label: "Switch Profile…", click: () => native("profiles") },
        {
          label: "Preferences…",
          accelerator: "CmdOrCtrl+,",
          click: () => openWorkspaceView("settings"),
        },
        { type: "separator" },
        { role: "close" },
      ],
    },
    { id: "workspace-edit", role: "editMenu" },
    { label: "Workspace", submenu: workspace },
    browserGoMenu(window),
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];
  const menu = Menu.buildFromTemplate(entries);
  const history = installCollectionHistory(
    menu.getMenuItemById("workspace-edit")!.submenu!,
    window,
    applyHistory,
  );
  if (process.platform === "darwin") menu.items[0].submenu!.insert(1, updateItem);
  Menu.setApplicationMenu(menu);
  const updateBrowserGo = bindBrowserGoMenu(menu, window);
  ipcMain.on("orbit:available", (event, ids: unknown) => {
    if (
      window.isDestroyed() ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      !Array.isArray(ids)
    )
      return;
    updateBrowserGo(ids);
    for (const [, id] of contextActions) menu.getMenuItemById(id)!.enabled = ids.includes(id);
  });
  app.on("second-instance", () => {
    if (!window.isDestroyed()) {
      window.restore();
      window.show();
      window.focus();
    }
  });
  return {
    updateHistory: history,
    setStudySession(id: string | null) {
      sessionId = id;
      for (const action of [
        "edit-review-note",
        "end-study",
        "review-info-current",
        "review-info-previous",
      ])
        menu.getMenuItemById(action)!.enabled = id !== null;
    },
  };
}
