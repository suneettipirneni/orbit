const { ipcRenderer } = require("electron");

if (process.isMainFrame) {
  window.addEventListener("orbit:content", () => ipcRenderer.send("orbit:content"), { once: true });
  ipcRenderer.on("orbit:study-blur", () => window.dispatchEvent(new Event("orbit:study-blur")));
  ipcRenderer.on("orbit:study-refresh", () => window.dispatchEvent(new Event("orbit:refresh")));
}
