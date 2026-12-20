import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { importStudyFile } from "./study-file-import.ts";
import { mappedImportReceipt } from "./mapped-import-receipt.ts";
import { basename, join } from "node:path";
import {
  iterateTextRows,
  readTextImportContext,
  readTextMetadata,
  writeMappedNotes,
} from "@orbit/collection/text-import";
import type { Call, ImportCollection, ImportOptions, TextPreview } from "@orbit/contracts";

interface Draft {
  /** Directory containing the requested files. */
  folder: string;
  /** Collection associated with this operation. */
  collection: ImportCollection;
  /** Preview of the proposed result. */
  preview: TextPreview;
}
const ticket = () => randomBytes(16).toString("hex");
const expired = () => Error("This preview expired. Choose the file again.");
const remove = (folder: string) => rm(folder, { recursive: true, force: true });

export function textImportSession(call: Call, staging?: string) {
  let draft: Draft | undefined;
  let completed: ReturnType<typeof mappedImportReceipt> | undefined;
  let tail = Promise.resolve();
  let generation = 0;
  function run<T>(fn: (check: () => void) => Promise<T>) {
    const version = generation;
    const check = () => {
      if (generation !== version) throw expired();
    };
    const result = tail.then(() => {
      check();
      return fn(check);
    });
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  function current(token: string) {
    if (draft?.preview.token !== token) throw expired();
    return draft;
  }
  async function clear() {
    const previous = draft;
    const receipt = completed;
    draft = undefined;
    completed = undefined;
    await receipt?.close();
    if (previous) await remove(previous.folder);
  }
  async function transferFor(collection: ImportCollection) {
    const context = await call("transferContext", {});
    if (context.collectionId !== collection.collectionId || context.profile !== collection.profile)
      throw expired();
    return context;
  }
  return {
    choose() {
      return run(async (check) => {
        const selected = await call("chooseTransferImport", {});
        if (!selected) return null;
        check();
        const { path, ...collection } = selected;
        const transfer = await transferFor(collection);
        check();
        if (/\.(?:apkg|zip|db)$/i.test(path))
          return importStudyFile(path, tmpdir(), transfer, call, check);
        const folder = await mkdtemp(
          staging ? join(staging, "input-") : join(tmpdir(), "orbit-text-import-"),
        );
        try {
          const source = join(folder, "source");
          const before = await stat(path, { bigint: true });
          if (!before.isFile()) throw Error("Choose a regular text file.");
          await copyFile(path, source);
          const after = await stat(path, { bigint: true });
          if (
            before.dev !== after.dev ||
            before.ino !== after.ino ||
            before.size !== after.size ||
            before.mtimeNs !== after.mtimeNs ||
            before.ctimeNs !== after.ctimeNs
          )
            throw Error("The file changed while opening it. Choose it again.");
          const context = await readTextImportContext(
            join(transfer.folder, "collection.anki2"),
            folder,
          );
          const preview = {
            ...(await readTextMetadata(source, context)),
            decks: context.decks,
            token: ticket(),
            name: basename(path),
            modified: Number(before.mtimeNs / 1_000_000n),
            bytes: Number(before.size),
          };
          await call("verifyImportCollection", collection);
          check();
          await clear();
          check();
          draft = { folder, collection, preview };
          return preview;
        } catch (error) {
          await remove(folder);
          throw error;
        }
      });
    },
    parse(token: string, delimiter: number) {
      return run(async (check) => {
        const entry = current(token);
        const transfer = await transferFor(entry.collection);
        check();
        const context = await readTextImportContext(
          join(transfer.folder, "collection.anki2"),
          entry.folder,
        );
        const metadata = await readTextMetadata(
          join(entry.folder, "source"),
          context,
          entry.preview.fixedDelimiter ? undefined : delimiter,
        );
        await call("verifyImportCollection", entry.collection);
        check();
        entry.preview = { ...entry.preview, ...metadata, decks: context.decks, token: ticket() };
        return entry.preview;
      });
    },
    commit(token: string, options: ImportOptions) {
      return run(async (check) => {
        if (completed?.token === token) {
          await call("verifyImportCollection", completed.collection);
          const report = await completed.summary();
          check();
          return report;
        }
        const entry = current(token);
        const path = join(entry.folder, ticket() + ".json");
        try {
          const rows = iterateTextRows(join(entry.folder, "source"), entry.preview.delimiter);
          await writeMappedNotes(path, rows, entry.preview, options);
          check();
          const result = await call("applyMappedNotes", {
            ...entry.collection,
            path,
            logPath: join(entry.folder, "result.pb"),
            typeId: options.typeId,
            deckId: options.deckId,
            fields: entry.preview.types.find((t) => t.id === options.typeId)?.fields ?? [],
          });
          completed = mappedImportReceipt(entry.folder, entry.collection, token, result);
          draft = undefined;
          await rm(join(entry.folder, "source"), { force: true });
          check();
          const report = await completed.summary();
          check();
          return report;
        } finally {
          await rm(path, { force: true });
        }
      });
    },
    rows(input: { token: string; group: string; offset: number }) {
      const receipt = completed;
      if (receipt?.token !== input.token) return call("importRows", input);
      return run(async (check) => {
        if (completed !== receipt) throw expired();
        await call("verifyImportCollection", receipt.collection);
        const rows = await receipt.rows(input.group, input.offset);
        check();
        return rows;
      });
    },
    discard(token: string) {
      return run(async () => {
        if (completed?.token !== token) current(token);
        await clear();
        return null;
      });
    },
    invalidate() {
      generation++;
      const next = tail.then(clear);
      tail = next.catch(() => {});
      return next;
    },
  };
}
