const { ipcRenderer } = require("electron");

if (process.isMainFrame) {
  window.addEventListener("orbit:content", () => ipcRenderer.send("orbit:content"), { once: true });
  ipcRenderer.once("orbit:study-start", (_event, id) => {
    history.replaceState(null, "", "/study-review?id=" + encodeURIComponent(id));
    window.dispatchEvent(new Event("orbit:study-start"));
  });
  ipcRenderer.on("orbit:study-blur", () => window.dispatchEvent(new Event("orbit:study-blur")));
  ipcRenderer.on("orbit:study-refresh", (_event, next) =>
    window.dispatchEvent(new CustomEvent("orbit:refresh", { detail: next })),
  );
}
