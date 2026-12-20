import type { FullSyncDirection } from "@orbit/contracts";
import { rmSync } from "node:fs";
import { backupFolder } from "../transfers/backups.ts";
import type { SyncContext } from "./context.ts";
import { auth, updatedPreferences, validateEndpoint } from "./profile.ts";

interface Negotiation {
  /** Whether the field must have a value. */
  required: "NO_CHANGES" | "NORMAL_SYNC" | "FULL_SYNC" | "FULL_UPLOAD" | "FULL_DOWNLOAD";
  /** Server address supplied for future requests. */
  newEndpoint?: string;
  /** Server update sequence number for media. */
  serverMediaUsn: number;
  /** Message returned by the sync server. */
  serverMessage: string;
}
const directions: Partial<Record<Negotiation["required"], FullSyncDirection[]>> = {
  FULL_SYNC: ["upload", "download"],
  FULL_UPLOAD: ["upload"],
  FULL_DOWNLOAD: ["download"],
};

export function collectionSync(ctx: SyncContext) {
  const { core, profile, store, prompts, jobs, notify, requireIdle, started, ended, state } = ctx;
  let choice = false;
  const normalLocking = core.query("PRAGMA locking_mode")[0][0] === "normal";

  function collectionStamp() {
    return JSON.stringify([core.query("SELECT mod,scm,ls FROM col"), core.invoke("GetUndoStatus")]);
  }

  function clearChoice() {
    if (choice) {
      choice = false;
      prompts.clear();
    }
  }
  function clearAuth() {
    const p = store.read();
    if (p.hkey) {
      rmSync(core.mediaDirectory + ".db2", { force: true });
      store.write(updatedPreferences(p));
    }
  }
  function failed(error: unknown) {
    if (
      state.closing ||
      state.quitting ||
      (error as NodeJS.ErrnoException)?.code === "ANKI_INTERRUPTED"
    )
      return;
    if ((error as NodeJS.ErrnoException)?.code === "ANKI_SYNC_AUTH_ERROR") {
      clearAuth();
      prompts.show({
        title: "Sign in to sync again",
        message: "Your sync server rejected this account’s credentials.",
        action: null,
      });
      return;
    }
    const message = error instanceof Error ? error.message : "Synchronization failed.";
    const network = (error as NodeJS.ErrnoException)?.code === "ANKI_NETWORK_ERROR";
    const prefs = store.read();
    prompts.show(
      {
        title: network ? "Couldn’t reach the sync server" : "Collection sync failed",
        message: network
          ? "Check your connection to " +
            store.publicSettings(prefs).server +
            " or review the address in Sync settings."
          : message,
        diagnostics: network
          ? message
              .split("\n")
              .filter((line) => line.trim())
              .map((line) => line.replace(/^Error details: /, "").replaceAll(" for url ()", ""))
              .join("\n")
          : undefined,
        dismissLabel: network ? "Close" : undefined,
        action: network ? "Retry sync" : null,
      },
      (a) => {
        if (a.accepted && network && JSON.stringify(store.read()) === JSON.stringify(prefs))
          start();
      },
    );
  }

  function restoreReaderMode() {
    // Full sync reopens SQLite in Anki's default exclusive locking mode.
    if (normalLocking) {
      core.query("PRAGMA journal_mode=delete");
      core.query("PRAGMA locking_mode=normal");
      if (core.query("PRAGMA journal_mode=wal")[0][0] !== "wal")
        throw Error("Could not reopen collection snapshot readers.");
      core.query("SELECT ver FROM col");
    }
  }

  async function performFull(direction: FullSyncDirection, serverUsn: number) {
    requireIdle();
    const prefs = store.read();
    started();
    let replaced = false;
    try {
      await jobs.run(direction, async () => {
        if (direction === "download") {
          await core.invokeAsync("CreateBackup", {
            backupFolder: backupFolder(core),
            force: true,
            waitForCompletion: true,
          });
          if (jobs.active?.stopping || state.closing) return;
        }
        try {
          await core.invokeAsync("FullUploadOrDownload", {
            auth: auth(prefs),
            upload: direction === "upload",
            ...(prefs.mediaEnabled && { serverUsn }),
          });
          replaced = direction === "download";
        } finally {
          restoreReaderMode();
        }
      });
    } catch (error) {
      failed(error);
    } finally {
      ended();
      if (replaced) notify("reopenAfterFullSync");
    }
  }
  async function negotiate() {
    const p = store.read();
    const result = await core.invokeAsync<Negotiation>("SyncCollection", {
      auth: auth(p),
      syncMedia: p.mediaEnabled,
    });
    if (state.closing || state.quitting || jobs.active?.stopping) return;
    if (result.newEndpoint) {
      validateEndpoint(result.newEndpoint);
      store.write({ ...p, currentEndpoint: result.newEndpoint });
    }
    const allowed = directions[result.required];
    if (allowed) {
      const stamp = collectionStamp(),
        profileState = JSON.stringify(store.read());
      choice = true;
      prompts.show(
        {
          title: "Full sync required",
          message:
            profile +
            " · " +
            (p.account ? p.account + " on " : "") +
            store.publicSettings(p).server,
          action: null,
          fullSync: { directions: allowed },
        },
        async (a) => {
          choice = false;
          if (!a.accepted || !a.direction || state.closing) return;
          if (
            jobs.active ||
            JSON.stringify(store.read()) !== profileState ||
            collectionStamp() !== stamp
          ) {
            prompts.show({
              title: "Sync changed",
              message:
                "The collection or account changed. Sync again to review the current copies.",
              action: null,
            });
            return;
          }
          await performFull(a.direction, result.serverMediaUsn);
        },
      );
    } else if (result.serverMessage)
      prompts.show({
        title: "Message from the sync server",
        message: result.serverMessage,
        action: null,
      });
  }
  function begin() {
    auth(store.read());
    prompts.clear();
    started();
    void jobs.run("sync", negotiate).catch(failed).finally(ended);
  }
  function start() {
    if (state.closing) throw Error("The profile is closing.");
    if (
      choice ||
      jobs.active?.kind === "sync" ||
      jobs.active?.kind === "upload" ||
      jobs.active?.kind === "download"
    )
      return;
    requireIdle();
    begin();
  }

  return {
    start,
    startOnQuit: begin,
    clearChoice,
    failed,
    get awaitingChoice() {
      return choice;
    },
  };
}
