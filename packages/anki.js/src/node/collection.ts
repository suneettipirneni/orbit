import { resolve } from "node:path";
import { snapshotAnkiDatabase } from "./package/export-source.ts";
import { exportOpenPackage } from "./package/export-open-package.ts";
import { readCollectionMedia } from "./media/read.ts";
import { writeCollectionMedia } from "./media/write.ts";
import { connectCollection } from "./collection/client.ts";
import type { Services } from "./collection/services.ts";

export interface NoteDraft {
  /** Identifier of the Anki note type. */
  noteTypeId: number;
  /** Note fields in schema order. */
  fields: Record<string, string>;
  /** Tags included in this note draft. */
  tags?: string[];
}
export interface RenderOptions {
  /** Text entered by the learner for comparison. */
  typedAnswer?: string;
  /** Apply the card's night mode styles. */
  night?: boolean;
}
interface PackageOptions {
  /** Preserve scheduling information in the package. */
  withScheduling?: boolean;
  /** Include deck preset definitions in the package. */
  withDeckConfigs?: boolean;
}
export type PackageUpdatePolicy = "ifNewer" | "always" | "never";
export interface ImportOptions extends PackageOptions {
  /** Import policy for existing notes. */
  updateNotes?: PackageUpdatePolicy;
  /** Import policy for existing note types. */
  updateNoteTypes?: PackageUpdatePolicy;
  /** Allow compatible note types to merge during import. */
  mergeNoteTypes?: boolean;
}
export interface ExportOptions extends PackageOptions {
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Include referenced media files in the export. */
  withMedia?: boolean;
  /** Use the older Anki package format. */
  legacy?: boolean;
  /** Allow replacing an existing destination file. */
  overwrite?: boolean;
}
export interface OpenOptions {
  /** Allow creating a collection if none exists. */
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
