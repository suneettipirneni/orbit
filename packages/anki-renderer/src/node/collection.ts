import { resolve } from "node:path";
import { snapshotAnkiDatabase } from "./package/export-source.ts";
import { exportOpenPackage } from "./package/export-open-package.ts";
import { readCollectionMedia } from "./media/read.ts";
import { writeCollectionMedia } from "./media/write.ts";
import { connectCollection } from "./collection/client.ts";
import type { Services } from "./collection/services.ts";

export interface NoteDraft {
  noteTypeId: number;
  fields: Record<string, string>;
  tags?: string[];
}
export interface RenderOptions {
  typedAnswer?: string;
  night?: boolean;
}
interface PackageOptions {
  withScheduling?: boolean;
  withDeckConfigs?: boolean;
}
export type PackageUpdatePolicy = "ifNewer" | "always" | "never";
export interface ImportOptions extends PackageOptions {
  updateNotes?: PackageUpdatePolicy;
  updateNoteTypes?: PackageUpdatePolicy;
  mergeNoteTypes?: boolean;
}
export interface ExportOptions extends PackageOptions {
  deckId?: number;
  withMedia?: boolean;
  legacy?: boolean;
  overwrite?: boolean;
}
export interface OpenOptions {
  create?: boolean;
  /** @deprecated Collection operations run inside Node. */
  python?: string;
}

export async function openAnkiCollection(path: string, options: OpenOptions = {}) {
  const databasePath = resolve(path);
  const worker = connectCollection(databasePath, options.create ?? false);
  let paths;
  try {
    paths = await worker.invoke("open");
  } catch (error) {
    await worker.close();
    throw error;
  }
  let tail = Promise.resolve();
  let closing: Promise<void> | undefined;
  function enqueue<T>(run: () => Promise<T>) {
    if (closing) return Promise.reject<T>(Error("Collection is closing."));
    const result = tail.then(run);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  function method<K extends keyof Services>(key: K) {
    return (...args: Parameters<Services[K]>) => enqueue(() => worker.invoke(key, ...args));
  }
  function close() {
    return (closing ??= tail.then(() => worker.close()));
  }
  return {
    ...paths,
    close,
    [Symbol.asyncDispose]: close,
    schedulerDeck: method("schedulerDeck"),
    schedulerQueue: method("schedulerQueue"),
    schedulerApplyTransform: method("schedulerApplyTransform"),
    schedulerGrade: method("schedulerGrade"),
    schedulerGradeResult: method("schedulerGradeResult"),
    schedulerLog: method("schedulerLog"),
    schedulerUndo: method("schedulerUndo"),
    decks: method("decks"),
    createDeck: method("createDeck"),
    noteTypes: method("noteTypes"),
    createNoteType: method("createNoteType"),
    updateTemplates: method("updateTemplates"),
    findNotes: method("findNotes"),
    findCards: method("findCards"),
    getNote: method("getNote"),
    addNote: method("addNote"),
    updateNote: method("updateNote"),
    renderCard: method("renderCard"),
    previewNote: method("previewNote"),
    writeMedia(name: string, bytes: Uint8Array) {
      const data = Buffer.from(bytes);
      return enqueue(() => writeCollectionMedia(paths.mediaDirectory, name, data));
    },
    readMedia: (name: string) => enqueue(() => readCollectionMedia(paths.mediaDirectory, name)),
    importPackage: (file: string, opts: ImportOptions = {}) =>
      enqueue(() => worker.invoke("importPackage", resolve(file), opts)),
    exportPackage: (file: string, opts: ExportOptions = {}) =>
      exportOpenPackage(file, opts, paths.mediaDirectory, (snapshot) =>
        enqueue(() => snapshotAnkiDatabase(databasePath, snapshot)),
      ),
  };
}
export type AnkiCollection = Awaited<ReturnType<typeof openAnkiCollection>>;
