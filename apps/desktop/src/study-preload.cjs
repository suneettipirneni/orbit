const { ipcRenderer } = require("electron");

if (process.isMainFrame) {
  ipcRenderer.on("orbit:study-blur", () => window.dispatchEvent(new Event("orbit:study-blur")));
  ipcRenderer.on("orbit:study-refresh", () => window.dispatchEvent(new Event("orbit:refresh")));
}
