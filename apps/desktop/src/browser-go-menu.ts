import { app, type BrowserWindow, type Menu, type MenuItemConstructorOptions } from "electron";

const focusCommands = [
  ["sidebar", "Focus Browser Sidebar", "CommandOrControl+Alt+L"],
  ["search", "Focus Search", "CommandOrControl+F"],
  ["results", "Focus Result List", "CommandOrControl+Shift+L"],
  ["note", "Edit Current Note", "CommandOrControl+Shift+E"],
] as const;
const rowCommands = [
  ["first", "First Result", "Alt+Shift+Up"],
  ["previous", "Previous Result", "Alt+Up"],
  ["next", "Next Result", "Alt+Down"],
  ["last", "Last Result", "Alt+Shift+Down"],
] as const;
const commands = [...focusCommands, ...rowCommands];
export function browserGoMenu(window: BrowserWindow): MenuItemConstructorOptions {
  const item = ([
    key,
    label,
    accelerator,
  ]: (typeof commands)[number]): MenuItemConstructorOptions => ({
    id: "browser-go-" + key,
    label,
    accelerator,
    // The browser handles these keys within result navigation so text editors keep their shortcuts.
    registerAccelerator: false,
    enabled: false,
    click: () => window.webContents.send("orbit:command", "browser-go-" + key),
  });
  return {
    label: "Go",
    submenu: [...focusCommands.map(item), { type: "separator" }, ...rowCommands.map(item)],
  };
}
export function bindBrowserGoMenu(menu: Menu, window: BrowserWindow) {
  let available: readonly string[] = [];
  let workspaceActive = true;
  function refresh() {
    for (const [key] of commands) {
      const id = "browser-go-" + key;
      menu.getMenuItemById(id)!.enabled =
        workspaceActive && window.isVisible() && available.includes(id);
    }
  }
  app.on("browser-window-focus", (_event, w) => {
    workspaceActive = w === window;
    refresh();
  });
  window.on("hide", refresh);
  window.on("show", refresh);
  return (ids: readonly string[]) => {
    available = ids;
    refresh();
  };
}
