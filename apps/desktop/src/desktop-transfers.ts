import { transferSession } from "./transfer-session.ts";
import { dialog, shell, type BrowserWindow } from "electron";
import { patchBytes, patchExtension } from "@orbit/contracts";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import type { Call, Commands } from "@orbit/contracts";
import { replaceCollection, collectionPackage } from "./desktop-collection-import.ts";
import { desktopExport } from "./desktop-export.ts";
import { importStudyFile } from "@orbit/api";

type TransferCommand = "chooseTransferImport" | "exportFile" | "chooseMediaFile" | "restoreBackup";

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
    context: Commands["transferContext"]["output"],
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
  async function importFile(
    path: string,
    context: Commands["transferContext"]["output"],
    check: () => void,
  ) {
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
  async function choose<K extends TransferCommand>(
    command: K,
    input: Commands[K]["input"],
    check: () => void,
  ) {
    check();
    const context = await engine("transferContext", {});
    check();
    if (command === "restoreBackup") {
      const { id } = input as Commands["restoreBackup"]["input"];
      return { started: await restore({ backupId: id }, context, check) };
    }
    if (command === "exportFile")
      return await desktopExport(
        window,
        context,
        input as Commands["exportFile"]["input"],
        engine,
        check,
        protect,
        session.confirm,
      );
    if ("profile" in input && input.profile !== context.profile)
      throw new Error("The open profile changed. Choose the file again.");
    if ("collectionId" in input && context.collectionId !== input.collectionId)
      throw new Error("The open collection changed. Choose the file again.");
    const importing = command === "chooseTransferImport";
    const selection = await dialog.showOpenDialog(window, {
      title: importing ? "Import" : "name" in input ? "Replace " + input.name : "Add media file",
      defaultPath: importing ? context.importDirectory || undefined : undefined,
      filters: importing
        ? [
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
          ]
        : undefined,
      properties: ["openFile"],
    });
    check();
    const path = selection.filePaths[0];
    if (selection.canceled || !path) return null;
    if (importing) {
      await engine("rememberTransferDirectory", {
        profile: context.profile,
        kind: "import",
        directory: dirname(path),
      });
      check();
      if (/\.(?:csv|tsv|txt)$/i.test(path))
        return { profile: context.profile, collectionId: context.collectionId, path };
      return importFile(path, context, check);
    }
    return path;
  }
  const call: Call = (command, input) => {
    if (command === "registerAnkiWeb")
      return shell.openExternal("https://ankiweb.net/account/register") as Promise<
        Commands[typeof command]["output"]
      >;
    if (command === "backupFolder") {
      const check = collectionCheck(generation);
      return engine("backupLocation", {}).then(async ({ folder }) => {
        check();
        const error = await shell.openPath(folder);
        if (error) throw new Error(error);
        return null;
      }) as Promise<Commands[typeof command]["output"]>;
    }
    if (
      command === "chooseTransferImport" ||
      command === "restoreBackup" ||
      command === "exportFile" ||
      command === "chooseMediaFile"
    ) {
      const check = collectionCheck(generation);
      return serialize(() =>
        choose(command, input as Commands[TransferCommand]["input"], check),
      ) as Promise<Commands[typeof command]["output"]>;
    }
    return engine(command, input);
  };
  return {
    call,
    openPackage(path: string) {
      const check = collectionCheck(generation);
      return serialize(async () => {
        check();
        const context = await engine("transferContext", {});
        check();
        return importFile(path, context, check);
      });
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
