import { existsSync, unlinkSync } from "node:fs";
import { randomFillSync } from "node:crypto";
import { join } from "node:path";
import type { Sqlite3Static, Sqlite3Result } from "@sqlite.org/sqlite-wasm";
import { snapshotFileIo } from "./snapshot-file-io.ts";

// The input is a closed snapshot. The worker creates all other files in an empty scratch directory.
export function snapshotVfs(sqlite: Sqlite3Static, source: string, folder: string) {
  const { capi, wasm } = sqlite;
  const io = snapshotFileIo(sqlite);
  const vfs = new capi.sqlite3_vfs();
  let temporary = 0;
  const name = "orbit-snapshot";
  const input = "collection.sqlite";
  const output = "compact.sqlite";
  function pathFor(ptr: number) {
    const file = wasm.cstrToJs(ptr);
    if (file === input) return source;
    if (file === output || file === output + "-journal") return join(folder, file);
  }
  vfs.$iVersion = 1;
  vfs.$mxPathname = 128;
  vfs.$szOsFile = capi.sqlite3_file.prototype.structInfo.sizeof;
  sqlite.vfs.installVfs({
    vfs: {
      struct: vfs,
      asDefault: true,
      name,
      methods: {
        xOpen: io.guard((_vfs, ptr, file, flags, outFlags) => {
          wasm.pokePtr(file, 0);
          const path = ptr ? pathFor(ptr) : join(folder, "sort-" + ++temporary);
          if (!path) return capi.SQLITE_CANTOPEN;
          const readOnly = !!(flags & capi.SQLITE_OPEN_READONLY);
          if (path === source && !readOnly) return capi.SQLITE_READONLY;
          io.open(file, path, flags);
          if (outFlags) wasm.poke32(outFlags, flags);
          return capi.SQLITE_OK;
        }),
        xDelete: io.guard((_vfs, ptr) => {
          const path = pathFor(ptr);
          if (!path || path === source) return capi.SQLITE_IOERR_DELETE;
          unlinkSync(path);
          return capi.SQLITE_OK;
        }),
        xAccess: io.guard((_vfs, ptr, _flags, result) => {
          const path = pathFor(ptr);
          wasm.poke32(result, path && existsSync(path) ? 1 : 0);
          return capi.SQLITE_OK;
        }),
        xFullPathname: (_vfs, ptr, length, dest) => {
          if ((wasm.cstrlen(ptr) ?? length) >= length) return capi.SQLITE_CANTOPEN;
          wasm.cstrncpy(dest, ptr, length);
          return capi.SQLITE_OK;
        },
        xRandomness: (_vfs, length, dest) => {
          try {
            randomFillSync(wasm.heap8u().subarray(dest, dest + length));
            // SQLite declares a byte count here. The WASM typings declare a result code.
            return length as Sqlite3Result;
          } catch {
            return 0;
          }
        },
        xSleep: () => 0,
        xCurrentTime: (_vfs, ptr) => {
          wasm.poke64f(ptr, Date.now() / 86400000 + 2440587.5);
          return capi.SQLITE_OK;
        },
      },
    },
  });
  return {
    name,
    input,
    output,
    error: io.error,
    close() {
      capi.sqlite3_vfs_unregister(vfs);
      vfs.dispose();
      io.close();
    },
  };
}
