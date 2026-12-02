# Anki collection engine for Node

`@orbit/anki-core` loads Anki 26.09.4's Rust collection engine through Node-API. Each open collection supports synchronous and background RPCs on the same backend. The higher-level `@orbit/anki-renderer/node` SDK adds card rendering and package transfers.

```ts
import { openCollection } from "@orbit/anki-core";

using collection = openCollection("./collection.anki2", { create: true });
const decks = collection.invoke<{ entries: { id: string; name: string }[] }>("GetDeckNames", {
  includeFiltered: true,
});
```

`invoke` takes a backend RPC name and a protobuf JSON object. Responses use lower camel case, named enums, decimal strings for 64-bit fields, and base64 for bytes. Backend exceptions expose the localized message and an `ANKI_` code. `invokeRaw` takes encoded protobuf bytes and returns a Buffer. Method names, requests, and responses come from the pinned [upstream schemas](https://github.com/ankitects/anki/tree/26.09.4/proto/anki).

Use `invokeAsync(method, input)` for operations such as `SyncCollection` or `FullUploadOrDownload`. A native worker performs the RPC while the JavaScript event loop remains available. Call `invoke("LatestProgress")`, `invoke("MediaSyncStatus")` or `invoke("AbortSync")` on the same owner while it runs. Await completion before making synchronous calls that need the collection lock. Closing the owner throws while a background call is pending. Anki runs media sync separately, so use `MediaSyncStatus` to check its completion.

`query(sql, args)` reads rows on the owner's SQLite connection. Use backend RPCs for collection changes so the scheduler, undo history, and synchronization metadata stay consistent. Set `allowSnapshotReaders: true` when an independent read-only connection needs access to committed WAL data. Close the owner with `close()` or `using`.

Build with Node 24+, Cargo, a native C/C++ toolchain, `protoc`, `curl`, and `tar`. Upstream pins Rust 1.97.1. The first build verifies SHA-256 digests for Anki and its translation resources, then uses the package's Cargo lockfile. Subsequent builds reuse the source and Cargo caches.

```sh
pnpm --filter @orbit/anki-core build
pnpm --filter @orbit/anki-core test
```

The build writes the host's Node-API binary and upstream notices to `dist/`. The desktop bundle includes this directory alongside the package's TypeScript entry point.
