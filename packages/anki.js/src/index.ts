import { mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, resolve } from "node:path";

export { containsReplicaData, stripReplicaFromSnapshot } from "./portable.ts";

interface NativeBackend {
  /** Invokes the named native command. */
  invoke(method: string, json: string): string;
  /** Runs the native command asynchronously. */
  invokeAsync(method: string, json: string): Promise<string>;
  /** Sends a pre-encoded native request. */
  invokeRaw(method: string, message: Buffer): Buffer;
  /** Executes a database command on the collection owner. */
  dbCommand(json: string): string;
}

type SqlValue = string | number | null | number[];

function createBackend(language: string) {
  const { CollectionBackend } = createRequire(import.meta.url)("@orbit/anki-core") as {
    CollectionBackend: new (languages: string[]) => NativeBackend;
  };
  return new CollectionBackend([language]);
}

// Inspect the original files before OpenCollection can create replacements.
// This is a trusted host call. The study client never accepts a pathname.
export function checkProfileFiles(database: string, media: string, linked: boolean) {
  createBackend("en-US").invoke(
    "OrbitProfile",
    JSON.stringify({ action: "checkFiles", database, media, linked }),
  );
}

// A trusted publisher selects the files. Only the encrypted objects land
// in the relay directory. Use the same streaming writer as the Expo host.
export function createSeedWriter(directory: string, secret: Buffer) {
  const backend = createBackend("en-US");
  const key = secret.toString("hex");
  async function write<T>(source: { file: string } | { manifest: string }): Promise<T> {
    return JSON.parse(
      await backend.invokeAsync(
        "OrbitProfile",
        JSON.stringify({
          action: "writeSeed",
          directory,
          secret: key,
          source,
        }),
      ),
    );
  }
  return {
    file: (file: string) =>
      write<{ name: string; size: number; sha256: string; chunks: string[] }>({ file }),
    manifest: (manifest: object) => write<string>({ manifest: JSON.stringify(manifest) }),
  };
}

// The standalone backend never opens Anki. Its async media work runs on
// the worker pool and cannot hold the scheduler's lock or delay close().
export function openMediaJournal(directory: string, key: string) {
  const backend = createBackend("en-US");
  return async <T>(action: string, input: object = {}): Promise<T> => {
    const json = await backend.invokeAsync(
      "OrbitMedia",
      JSON.stringify({ ...input, action, directory, key }),
    );
    return JSON.parse(json) as T;
  };
}

export function openCollection(
  path: string,
  options: { create?: boolean; language?: string; allowSnapshotReaders?: boolean } = {},
) {
  const databasePath = resolve(path);
  if (options.create) mkdirSync(dirname(databasePath), { recursive: true });
  else if (!statSync(databasePath).isFile()) throw Error("Expected an Anki collection file.");
  const extension = extname(databasePath);
  const stem = extension ? databasePath.slice(0, -extension.length) : databasePath;
  const mediaDirectory = stem + ".media";
  const native = createBackend(options.language ?? Intl.DateTimeFormat().resolvedOptions().locale);
  let closed = false;
  let pending = 0;
  function assertOpen() {
    if (closed) throw Error("The collection is closed.");
  }
  function assertCanInvoke(method: string) {
    assertOpen();
    if (pending && (method === "CloseCollection" || method === "OpenCollection"))
      throw Error("Cannot change the open collection while a native operation is pending.");
  }
  function invoke<Result = unknown>(method: string, input: object = {}): Result {
    assertCanInvoke(method);
    return JSON.parse(native.invoke(method, JSON.stringify(input))) as Result;
  }
  async function invokeAsync<Result = unknown>(
    method: string,
    input: object = {},
  ): Promise<Result> {
    assertCanInvoke(method);
    // Lifecycle transitions complete before another caller can submit work.
    if (method === "OpenCollection" || method === "CloseCollection")
      return invoke<Result>(method, input);
    pending++;
    try {
      return JSON.parse(await native.invokeAsync(method, JSON.stringify(input))) as Result;
    } finally {
      pending--;
    }
  }
  invoke("OpenCollection", {
    collectionPath: databasePath,
    mediaFolderPath: mediaDirectory,
    mediaDbPath: mediaDirectory + ".db2",
  });
  function close() {
    if (closed) return;
    invoke("CloseCollection");
    closed = true;
  }
  function query(sql: string, args: SqlValue[] = []): SqlValue[][] {
    assertOpen();
    return JSON.parse(
      native.dbCommand(JSON.stringify({ kind: "query", sql, args, first_row_only: false })),
    );
  }
  try {
    mkdirSync(mediaDirectory, { recursive: true });
    if (options.allowSnapshotReaders) {
      // Anki opens in exclusive WAL mode. Leave WAL before changing the lock mode.
      query("PRAGMA journal_mode=delete");
      query("PRAGMA locking_mode=normal");
      if (query("PRAGMA journal_mode=wal")[0]?.[0] !== "wal")
        throw Error("Could not enable collection snapshot readers.");
      query("SELECT ver FROM col");
    }
  } catch (error) {
    close();
    throw error;
  }
  return {
    databasePath,
    mediaDirectory,
    invoke,
    invokeAsync,
    close,
    [Symbol.dispose]: close,
    invokeRaw(method: string, message: Uint8Array): Buffer {
      assertCanInvoke(method);
      return native.invokeRaw(
        method,
        Buffer.from(message.buffer, message.byteOffset, message.byteLength),
      );
    },
    query,
  };
}

export type CoreCollection = ReturnType<typeof openCollection>;
