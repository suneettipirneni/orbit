import { BrowserWindow, nativeTheme, systemPreferences } from "electron";
import { fileURLToPath } from "node:url";

export function createWindow(
  title: string,
  width: number,
  height: number,
  trustedOrigin: string,
  surface: "workspace" | "viewer" | "study" | "preview" = "viewer",
  clozeSuggestions = false,
) {
  const sidebarMaterial = process.platform === "darwin" && surface === "workspace";
  const window = new BrowserWindow({
    title,
    width,
    height,
    show: false,
    ...(process.platform === "darwin" &&
      ({
        titleBarStyle: "hidden",
        titleBarOverlay: true,
        trafficLightPosition: { x: 14, y: 17 },
      } as const)),
    ...(sidebarMaterial
      ? ({
          vibrancy: "sidebar",
          visualEffectState: "followWindow",
          backgroundColor: "#00000000",
        } as const)
      : { backgroundColor: nativeTheme.shouldUseDarkColors ? "#171719" : "#ffffff" }),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      ...((surface === "study" || surface === "preview") && {
        preload: fileURLToPath(new URL("./study-preload.cjs", import.meta.url)),
      }),
      ...(surface === "workspace" && {
        additionalArguments: clozeSuggestions ? ["--orbit-local-cloze"] : [],
        preload: fileURLToPath(new URL("./workspace-preload.cjs", import.meta.url)),
      }),
    },
  });
  window.on("page-title-updated", (event) => event.preventDefault());
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  const session = contents.session;
  session.setPermissionRequestHandler((source, permission, respond, details) => {
    const singleSource =
      permission === "media" &&
      "mediaTypes" in details &&
      details.mediaTypes?.length === 1 &&
      (details.mediaTypes[0] === "audio" || details.mediaTypes[0] === "video");
    if (
      !singleSource ||
      !details.isMainFrame ||
      new URL(details.requestingUrl).origin !== trustedOrigin ||
      source.getURL().split("#")[0] !== trustedOrigin + "/"
    )
      return respond(false);
    if (process.platform !== "darwin") return respond(true);
    void systemPreferences
      .askForMediaAccess(details.mediaTypes?.[0] === "video" ? "camera" : "microphone")
      .then(respond, () => respond(false));
  });
  session.setPermissionCheckHandler(
    (source, permission, origin, details) =>
      permission === "media" &&
      (details.mediaType === "audio" || details.mediaType === "video") &&
      origin === trustedOrigin &&
      !!source &&
      source.getURL().split("#")[0] === trustedOrigin + "/",
  );
  return window;
}

// The first browser paint can be an empty root. Prefer the renderer's first
// usable content, with a bounded fallback for slow collections or error states.
export function firstContent(window: BrowserWindow) {
  const ipc = window.webContents.ipc;
  let resolve!: () => void;
  const ready = new Promise<void>((done) => {
    resolve = done;
  });
  function rendered(event: Electron.IpcMainEvent) {
    if (!window.isDestroyed() && event.senderFrame === window.webContents.mainFrame) resolve();
  }
  ipc.on("orbit:content", rendered);
  window.once("closed", resolve);
  return async () => {
    const fallback = setTimeout(resolve, 500);
    await ready;
    clearTimeout(fallback);
    ipc.removeListener("orbit:content", rendered);
    window.removeListener("closed", resolve);
  };
}
