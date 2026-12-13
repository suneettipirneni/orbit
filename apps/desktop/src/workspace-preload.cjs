const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame) {
  window.addEventListener("orbit:content", () => ipcRenderer.send("orbit:content"), { once: true });
  if (process.platform === "darwin") {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.setAttribute("data-native-sidebar", "");
    });
  }
  contextBridge.exposeInMainWorld("orbitAppearance", {
    read: () => ipcRenderer.invoke("orbit:appearance"),
    save: (mode) => ipcRenderer.invoke("orbit:appearance", mode),
  });
  contextBridge.exposeInMainWorld("orbitQuit", {
    respond: (id, accepted) => ipcRenderer.send("orbit:quit-response", id, accepted),
    ready: (ready) => ipcRenderer.send("orbit:quit-ready", ready),
  });
  contextBridge.exposeInMainWorld("orbitProfiles", {
    run: (operation) => ipcRenderer.invoke("orbit:profiles", operation),
  });
}

if (process.isMainFrame && process.argv.includes("--orbit-local-cloze")) {
  contextBridge.exposeInMainWorld("orbitCloze", {
    suggest: (id, text) => ipcRenderer.invoke("orbit:cloze-suggest", id, text),
    cancel: (id) => ipcRenderer.invoke("orbit:cloze-cancel", id),
  });
}

function commandScope() {
  return (
    Array.from(
      document.querySelectorAll('[role="dialog"][data-open],[role="alertdialog"][data-open]'),
    ).at(-1) || document
  );
}
function events(scope) {
  return Array.from(scope.querySelectorAll("[data-workspace-events]")).flatMap((el) =>
    el.dataset.workspaceEvents.split(" ").filter(Boolean),
  );
}
function commands(scope) {
  return Array.from(
    scope.querySelectorAll('button[data-workspace-command]:enabled:not([aria-expanded="true"])'),
  );
}
const commandName = (button) => button.dataset.workspaceCommand || button.id;

ipcRenderer.on("orbit:event", (_event, name, detail) =>
  window.dispatchEvent(new CustomEvent("orbit:" + name, { detail })),
);
ipcRenderer.on("orbit:command", (_event, id) => {
  const scope = commandScope();
  if (events(scope).includes(id))
    window.dispatchEvent(new CustomEvent("orbit:workspace-command", { detail: id }));
  else
    commands(scope)
      .find((button) => commandName(button) === id)
      ?.click();
});
window.addEventListener("DOMContentLoaded", () => {
  if (process.isMainFrame) {
    // Chromium can destroy renderer-initiated windows without a BrowserWindow
    // close event. Route the workspace's close request through the native path.
    window.addEventListener("orbit:close-workspace", () =>
      ipcRenderer.send("orbit:close-workspace"),
    );
    contextBridge.executeInMainWorld({
      func: () => {
        window.close = () => {
          window.dispatchEvent(new Event("orbit:close-workspace"));
        };
      },
    });
  }
  let previous;
  function update() {
    const scope = commandScope();
    const ids = [...new Set([...commands(scope).map(commandName), ...events(scope)])];
    const current = ids.join(",");
    if (current !== previous) ipcRenderer.send("orbit:available", ids);
    previous = current;
  }
  new MutationObserver(update).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "id",
      "disabled",
      "data-open",
      "aria-expanded",
      "aria-modal",
      "data-workspace-command",
      "data-workspace-events",
    ],
  });
  update();
});
