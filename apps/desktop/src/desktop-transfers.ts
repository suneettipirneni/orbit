import { withHandlers, type CommandHandlers } from "./command-handlers.ts";
import { transferSession } from "./transfer-session.ts";
import { dialog, shell, type BrowserWindow } from "electron";
import { patchBytes, patchExtension } from "@orbit/contracts";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import type { Call, Commands } from "@orbit/contracts";
import { replaceCollection, collectionPackage } from "./desktop-collection-import.ts";
import { desktopExport } from "./desktop-export.ts";
import { importStudyFile } from "@orbit/api";

type Context = Commands["transferContext"]["output"];

export function desktopTransfers(
  window: BrowserWindow,
  service: Call,
  staging: string,
  whileCollectionReadsSuspended: (operation: () => Promise<void>) => Promise<void>,
) {
  const session = transferSession(service, () => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed())
      window.webContents.send("orbit:event", "promptChanged");
  });
  const engine = session.call;
  let generation = 0;
  let closing = false;
  let active: Promise<unknown> = Promise.resolve();
  function serialize<T>(operation: () => Promise<T>) {
    const next = active.then(operation);
    active = next.catch(() => {});
    return next;
  }
  let fileOperation: Promise<unknown> | undefined;
  async function protect<T>(operation: () => Promise<T>) {
    const work = operation();
    fileOperation = work;
    try {
      return await work;
    } finally {
      fileOperation = undefined;
    }
  }
  function restore(
    source: { path: string } | { backupId: string },
    context: Context,
    check: () => void,
  ) {
    return protect(() =>
      replaceCollection(
        source,
        context,
        engine,
        check,
        whileCollectionReadsSuspended,
        session.confirm,
      ),
    );
  }
  async function importFile(path: string, context: Context, check: () => void) {
    if (patchExtension.test(path)) {
      const info = await stat(path);
      if (!info.isFile() || info.size > patchBytes)
        throw Error("Choose a study patch up to 10 MB.");
      const text = await readFile(path, "utf8");
      check();
      await engine("queueStudyPatch", {
        collectionId: context.collectionId,
        name: basename(path).replace(patchExtension, ""),
        text,
      });
      check();
      window.webContents.send("orbit:event", "studyPatch");
      return null;
    }
    if (collectionPackage(path)) {
      await restore({ path }, context, check);
      return null;
    }
    return protect(() => importStudyFile(path, staging, context, engine, check));
  }
  const collectionCheck = (version: number) => () => {
    if (closing || version !== generation || window.isDestroyed())
      throw new Error("The open collection changed. Choose the file again.");
  };
  // Capture the profile generation before queueing. A picker queued by
  // the previous profile must never open against the new collection.
  function transfer<T>(work: (context: Context, check: () => void) => Promise<T>) {
    const check = collectionCheck(generation);
    return serialize(async () => {
      check();
      const context = await engine("transferContext", {});
      check();
      return work(context, check);
    });
  }
  const handlers: CommandHandlers = {
    registerAnkiWeb: () => shell.openExternal("https://ankiweb.net/account/register"),
    async backupFolder() {
      const check = collectionCheck(generation);
      const { folder } = await engine("backupLocation", {});
      check();
      const error = await shell.openPath(folder);
      if (error) throw Error(error);
      return null;
    },
    restoreBackup: ({ id }) =>
      transfer(async (context, check) => ({
        started: await restore({ backupId: id }, context, check),
      })),
    exportFile: (input) =>
      transfer((context, check) =>
        desktopExport(window, context, input, engine, check, protect, session.confirm),
      ),
    chooseMediaFile: (input) =>
      transfer(async (context, check) => {
        if (input.profile !== context.profile)
          throw new Error("The open profile changed. Choose the file again.");
        if (context.collectionId !== input.collectionId)
          throw new Error("The open collection changed. Choose the file again.");
        const selection = await dialog.showOpenDialog(window, {
          title: "name" in input ? "Replace " + input.name : "Add media file",
          properties: ["openFile"],
        });
        check();
        return selection.canceled ? null : selection.filePaths[0] || null;
      }),
    chooseTransferImport: () =>
      transfer(async (context, check) => {
        const selection = await dialog.showOpenDialog(window, {
          title: "Import",
          defaultPath: context.importDirectory || undefined,
          filters: [
            {
              name: "Supported files",
              extensions: [
                "ankipatch",
                "antipatch",
                "apkg",
                "colpkg",
                "zip",
                "csv",
                "tsv",
                "txt",
                "db",
              ],
            },
          ],
          properties: ["openFile"],
        });
        check();
        const path = selection.filePaths[0];
        if (selection.canceled || !path) return null;
        await engine("rememberTransferDirectory", {
          profile: context.profile,
          kind: "import",
          directory: dirname(path),
        });
        check();
        if (/\.(?:csv|tsv|txt)$/i.test(path))
          return { profile: context.profile, collectionId: context.collectionId, path };
        return importFile(path, context, check);
      }),
  };
  return {
    call: withHandlers(engine, handlers),
    openPackage(path: string) {
      return transfer((context, check) => importFile(path, context, check));
    },
    async prepareQuit() {
      closing = true;
      await Promise.all([fileOperation?.catch(() => {}), session.close()]);
    },
    invalidate() {
      generation++;
      session.invalidate();
    },
  };
}
