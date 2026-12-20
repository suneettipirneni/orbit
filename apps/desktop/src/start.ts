import { desktopUpdates } from "./updates/controller.ts";
import { accountFile } from "./account-storage.ts";
import { installSyncAccount } from "./sync-account.ts";
import { installCardNetworkPolicy } from "./card-network.ts";
import { startDesktopCollection } from "./collection-process.ts";
import { clozeExecutable, installClozeSuggestion } from "./cloze-suggestion.ts";
import { recoverCollections } from "./collection-install.ts";
import { desktopStudy } from "./desktop-study.ts";
import { desktopTransfers } from "./desktop-transfers.ts";
import { receivePackageFiles } from "./package-files.ts";
import { previewWindow } from "./preview-window.ts";
import type { ReviewCardPosition } from "@orbit/contracts";
import { reviewInfoWindows } from "./review-info-windows.ts";
import { reviewSummaryWindow } from "./review-summary-window.ts";
import { desktopNotice } from "./desktop-notice.ts";
import { showStartupError } from "./startup-error.ts";
import { app } from "electron";
import { desktopProfile } from "./profiles.ts";
import { installProfileControls } from "./profile-controls.ts";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { listen, openImportStaging } from "@orbit/api";
import { startWorkspaceEngine } from "@orbit/collection";
import { installMenu } from "./menu.ts";
import { installWorkspaceQuit } from "./workspace-quit.ts";
import { loadAppearance } from "./appearance.ts";
import { createWindow, firstContent } from "./window.ts";

const base = resolve(
  process.env.ORBIT_DATA_DIR ||
    join(
      process.platform === "darwin"
        ? join(homedir(), "Library/Application Support")
        : process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || join(homedir(), ".local/share"),
      "Orbit",
    ),
);
app.setName("Orbit");
const userData = join(base, ".electron");
mkdirSync(userData, { recursive: true });
app.setPath("userData", userData);
const packages = receivePackageFiles();
if (!app.requestSingleInstanceLock()) app.quit();
else
  void app
    .whenReady()
    .then(start)
    .catch((error) => {
      return showStartupError("Orbit could not start", error);
    });

async function start() {
  await recoverCollections(base);
  const [profile, staging, installAppearance] = await Promise.all([
    desktopProfile(base, userData),
    openImportStaging(userData),
    loadAppearance(userData),
  ]);
  function previewChanged(open: boolean) {
    if (!window.isDestroyed()) window.webContents.send("orbit:preview-open", open);
  }
  const preview = previewWindow(() => server.clearPreview(), previewChanged);
  const server = await listen(
    (command, input) => transfers.call(command, input),
    true,
    (cardId, cursor, follow) => preview.open(server.url, cardId, cursor, follow),
    staging,
    (options) => transfers.call("exportFile", options),
    (location) => {
      if (!window.isDestroyed())
        window.webContents.send("orbit:event", "previewLocation", location);
    },
  );
  const origin = new URL(server.url).origin;
  const executable = clozeExecutable();
  if (profile.create) mkdirSync(join(base, profile.name), { recursive: true, mode: 0o700 });
  // Start opening the collection while Electron creates its first window.
  // Install the event consumers synchronously before yielding to IPC.
  const account = accountFile(join(base, profile.name), userData);
  const engine = startWorkspaceEngine(
    {
      databasePath: profile.path,
      profile: profile.name,
      language: profile.language,
      create: profile.create,
      automaticSync: true,
      pauseFile: account.path + ".paused",
    },
    onCollectionEvent,
    startDesktopCollection,
  );
  const window = createWindow("Orbit", 1280, 800, origin, "workspace", !!executable);
  window.webContents.on("did-finish-load", () => previewChanged(preview.isOpen()));
  installAppearance(window, origin);
  installSyncAccount(window, origin, join(base, profile.name), account, engine.call, profile.defer);
  const profiles = installProfileControls(window, origin, base, profile.name, profile);
  installCardNetworkPolicy(
    window.webContents.session,
    async () => (await engine.call("cardNetworkSettings", {})).domains,
  );
  const info = reviewInfoWindows(server.url);
  const openInfo = (position: ReviewCardPosition) => {
    void info.open(position).catch((error) => desktopNotice(window, "Card info", error));
  };
  const summary = reviewSummaryWindow(
    server.url,
    (id) => study.call("reviewSummaryAction", { id, action: "close" }),
    (error) => desktopNotice(window, "Study session", error),
  );
  const transfers = desktopTransfers(
    window,
    (command, input) => study.call(command, input),
    staging,
    server.whileCollectionReadsSuspended,
  );
  const cancelSuggestion = installClozeSuggestion(window, origin, executable);
  async function nativeAction(action: string) {
    if (action === "profiles")
      return profile.choose(window, (e) => desktopNotice(window, "Switch profile", e));
    window.webContents.send("orbit:event", action);
  }
  const updates = desktopUpdates(window, origin, () => quit.stopping || profile.pending);
  const { updateHistory, setStudySession } = installMenu(
    window,
    (action) => {
      void nativeAction(action).catch((error) => desktopNotice(window, "Anki", error));
    },
    (action) => engine.call("applyCollectionHistory", action),
    (command, id) => {
      void study
        .call(command, { id })
        .catch((error) => desktopNotice(window, "Study session", error));
    },
    openInfo,
    updates.item,
  );
  const study = desktopStudy({
    workspace: window,
    workspaceUrl: server.url,
    scheduler: (command, input) =>
      command === "native" &&
      "action" in input &&
      typeof input.action === "string" &&
      ["profiles", "settings", "statistics"].includes(input.action)
        ? nativeAction(input.action).then(() => null as never)
        : engine.call(command, input),
    setMenu: setStudySession,
    showInfo: openInfo,
    refreshInfo: info.refresh,
    openFrame: server.openStudyFrame,
    refreshWorkspace() {
      if (window.isDestroyed()) return;
      preview.refresh();
      summary.refresh();
      info.refresh();
      window.webContents.send("orbit:event", "refresh");
    },
    summary,
  });
  function onCollectionEvent(event: string) {
    if (window.isDestroyed()) return;
    if (quit.stopping && event !== "promptChanged") return;
    if (quit.stopping) window.show();
    if (event.startsWith("history ")) updateHistory(JSON.parse(event.slice(8)));
    else if (event === "reload") {
      study.reset();
      transfers.invalidate();
      cancelSuggestion();
      server.clearPreview();
      void server.clearImports().catch((error) => console.error(error));
      info.close();
      preview.close();
      summary.close();
      if (window.isVisible()) window.reload();
    } else if (event === "reviewInvalidated") {
      study.invalidate();
    } else if (event === "orbitConflictRefresh") {
      // A retained answer can change the comparison without changing
      // the live schedule. Keep the active review turn intact.
      info.refresh();
    } else if (event === "orbitWorkspaceRefresh") {
      study.updateWorkspace();
    } else if (event === "refresh" || event === "orbitRefresh") {
      study.refresh(event === "orbitRefresh");
    } else if (event === "syncActivity" || event === "promptChanged") {
      window.webContents.send("orbit:event", event);
    }
  }
  const quit = installWorkspaceQuit(
    window,
    origin,
    engine,
    async () => {
      cancelSuggestion();
      packages.suspend();
      await profiles.prepareQuit();
      await transfers.prepareQuit();
    },
    () => {
      profile.cancel();
      updates.cancel();
    },
  );
  // Renderer calls already wait for the owner to open the profile.
  const content = firstContent(window);
  const loaded = window.loadURL(server.url);
  void loaded.catch(() => {}); // Handled below, after checking engine startup.
  await engine.ready.catch(async (error) => {
    quit.allowExit();
    await server.close();
    if (!window.isDestroyed()) window.destroy();
    throw error;
  });
  void loaded
    .then(content)
    .then(() => {
      if (window.isDestroyed() || quit.stopping) return;
      window.show();
      packages.ready(
        (path) => transfers.openPackage(path),
        (title, error) => desktopNotice(window, title, error),
      );
    })
    .catch((error) => console.error(error));
  await engine.closed.then(async (code) => {
    transfers.invalidate();
    study.reset();
    summary.close();
    info.close();
    await server.close();
    profiles.collectionClosed();
    if (!profile.pending) await updates.closed(code);
    quit.allowExit();
    await profile.closed(code);
    if (!quit.stopping && code !== 0) {
      if (!window.isDestroyed()) window.hide();
      return showStartupError(
        "Collection closed unexpectedly",
        "Orbit could not keep the collection open. Reopen Orbit to try again.",
      );
    }
    app.quit();
  });
}
