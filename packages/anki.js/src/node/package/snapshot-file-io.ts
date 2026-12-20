import {
  closeSync,
  constants,
  fsyncSync,
  fstatSync,
  ftruncateSync,
  openSync,
  readSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import type { Sqlite3Static, Sqlite3Result } from "@sqlite.org/sqlite-wasm";

// Only the export worker has access to these handles, so file locks are uncontended.
export function snapshotFileIo(sqlite: Sqlite3Static) {
  const { capi, wasm } = sqlite;
  const io = new capi.sqlite3_io_methods();
  const handles = new Map<number, { fd: number; remove?: string }>();
  let failure: unknown;
  function guard<Args extends number[]>(action: (...args: Args) => Sqlite3Result) {
    return (...args: Args) => {
      try {
        return action(...args);
      } catch (error) {
        failure ??= error;
        return capi.SQLITE_IOERR;
      }
    };
  }
  function fd(file: number) {
    return handles.get(file)!.fd;
  }
  // The type declarations omit the $ prefix on this generated C struct member.
  Object.assign(io, { $iVersion: 1 });
  sqlite.vfs.installVfs({
    io: {
      struct: io,
      methods: {
        xClose: guard((file) => {
          const handle = handles.get(file)!;
          closeSync(handle.fd);
          handles.delete(file);
          if (handle.remove) unlinkSync(handle.remove);
          return capi.SQLITE_OK;
        }),
        xRead: guard((file, buf, size, offset) => {
          const heap = wasm.heap8u();
          for (let n = 0; n < size;) {
            const read = readSync(fd(file), heap, buf + n, size - n, Number(offset) + n);
            if (!read) {
              heap.fill(0, buf + n, buf + size);
              return capi.SQLITE_IOERR_SHORT_READ;
            }
            n += read;
          }
          return capi.SQLITE_OK;
        }),
        xWrite: guard((file, buf, size, offset) => {
          const heap = wasm.heap8u();
          for (let n = 0; n < size;) {
            const wrote = writeSync(fd(file), heap, buf + n, size - n, Number(offset) + n);
            if (!wrote) return capi.SQLITE_IOERR_WRITE;
            n += wrote;
          }
          return capi.SQLITE_OK;
        }),
        xFileSize: guard((file, ptr) => {
          wasm.poke64(ptr, fstatSync(fd(file), { bigint: true }).size);
          return capi.SQLITE_OK;
        }),
        xTruncate: guard((file, size) => {
          ftruncateSync(fd(file), Number(size));
          return capi.SQLITE_OK;
        }),
        xSync: guard((file) => {
          fsyncSync(fd(file));
          return capi.SQLITE_OK;
        }),
        xLock: () => capi.SQLITE_OK,
        xUnlock: () => capi.SQLITE_OK,
        xCheckReservedLock: (_file, ptr) => {
          wasm.poke32(ptr, 0);
          return capi.SQLITE_OK;
        },
        xFileControl: () => capi.SQLITE_NOTFOUND,
        xDeviceCharacteristics: () => 0,
      },
    },
  });
  return {
    guard,
    error: () => failure,
    open(file: number, path: string, flags: number) {
      let mode = flags & capi.SQLITE_OPEN_READONLY ? constants.O_RDONLY : constants.O_RDWR;
      if (flags & capi.SQLITE_OPEN_CREATE) mode |= constants.O_CREAT;
      if (flags & capi.SQLITE_OPEN_EXCLUSIVE) mode |= constants.O_EXCL;
      const fd = openSync(path, mode | (constants.O_NOFOLLOW ?? 0), 0o600);
      handles.set(file, { fd, remove: flags & capi.SQLITE_OPEN_DELETEONCLOSE ? path : undefined });
      wasm.pokePtr(file, io.pointer);
    },
    close() {
      for (const { fd } of handles.values()) closeSync(fd);
      io.dispose();
    },
  };
}
