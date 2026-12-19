const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame) {
  window.addEventListener("orbit:content", () => ipcRenderer.send("orbit:content"), { once: true });
  // Delay hover slightly so crossing a table of Study buttons doesn't launch Chromium.
  let intent;
  function prepare(event) {
    const button = event.target.closest?.("button[data-study]:enabled");
    if (!button) return;
    clearTimeout(intent);
    if (event.type === "pointerdown") ipcRenderer.send("orbit:prepare-review");
    else
      intent = setTimeout(() => {
        if (button.matches(":enabled:is(:hover,:focus)")) ipcRenderer.send("orbit:prepare-review");
      }, 65);
  }
  window.addEventListener("orbit:prepare-review", () => ipcRenderer.send("orbit:prepare-review"));
  window.addEventListener("orbit:discard-review", () => {
    clearTimeout(intent);
    ipcRenderer.send("orbit:discard-review");
  });
  document.addEventListener("pointerover", prepare);
  document.addEventListener("focusin", prepare);
  document.addEventListener("pointerdown", prepare);
  contextBridge.exposeInMainWorld("orbitNativeSidebar", process.platform === "darwin");
  let version = "";
  ipcRenderer.on("orbit:update-ready", (_event, target) => {
    version = target;
    window.dispatchEvent(new Event("orbit:update-ready"));
  });
  contextBridge.exposeInMainWorld("orbitUpdates", {
    version: () => version,
    restart: () => ipcRenderer.send("orbit:update-restart"),
  });
  let previewOpen = false;
  ipcRenderer.on("orbit:preview-open", (_event, open) => {
    previewOpen = open;
  });
  contextBridge.exposeInMainWorld("orbitPreviewOpen", () => previewOpen);
  contextBridge.exposeInMainWorld("orbitAccount", {
    pause: (paused) => ipcRenderer.invoke("orbit:account", { action: "pause", paused }),
    run: (input) => ipcRenderer.invoke("orbit:account", input),
  });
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
  return Array.from(scope.querySelectorAll("[data-workspace-events]:not([inert] *)")).flatMap(
    (el) => el.dataset.workspaceEvents.split(" ").filter(Boolean),
  );
}
function commands(scope) {
  return Array.from(
    scope.querySelectorAll(
      'button[data-workspace-command]:enabled:not([aria-expanded="true"]):not([inert] *)',
    ),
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
  // Virtual rows, chart marks and text updates don't change the native menu.
  const menuTarget =
    '[data-workspace-command],[data-workspace-events],[role="dialog"],[role="alertdialog"]';
  function affectsMenu(node) {
    return (
      node.nodeType === Node.ELEMENT_NODE &&
      (node.matches(menuTarget) || node.querySelector(menuTarget))
    );
  }
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (
        change.type === "attributes" ||
        Array.prototype.some.call(change.addedNodes, affectsMenu) ||
        Array.prototype.some.call(change.removedNodes, affectsMenu)
      ) {
        update();
        return;
      }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "id",
      "disabled",
      "inert",
      "data-open",
      "aria-expanded",
      "aria-modal",
      "data-workspace-command",
      "data-workspace-events",
    ],
  });
  update();
});
