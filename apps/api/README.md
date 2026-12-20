# Orbit local API

`@orbit/api` serves the built [web workspace](../web/README.md) and routes requests to a [collection owner](../../packages/collection/README.md). Each listener binds to a random loopback port. [Electron](../desktop/README.md) supplies its own command handlers and window callbacks.

## Run a private workspace

From the repository root, follow the [source setup](../../README.md#run-from-source-on-macos), then run `pnpm dev`. Open the complete URL printed by the process. Its fragment contains the session token, so keep it out of screenshots and issue reports. The [standalone launcher](src/start.ts) creates `.orbit-data/web/collection.anki2` by default. Set `ORBIT_WEB_DATA_DIR` to use a different directory.

## Trace a browser request

1. [HTTP handling](src/http.ts) checks the host and authorization and serves static assets and note media.
2. [Dispatch](src/dispatch.ts) tries the feature routes. A route returns `undefined` synchronously to decline a command. A promise claims the request even if it resolves to `null`. Declaring a whole route `async` would prevent later routes from running.
3. [Browser search](src/browser-search.ts) validates the view, sort and pagination options. For `browseCardGrid` it combines an owner search with committed SQLite data through [collection reads](src/collection-reads.ts). The read callback may retry. Keep writes outside it.
4. [Commit notices](src/commit-notices.ts) report changes to the caller. Check this path when a write should refresh another window.

For a new command, add its [contract](../../packages/contracts/README.md), validate renderer input and desktop access in the owning route, then cover rejected requests in [route boundaries](test/route-boundaries.test.ts).

## Check changes

Run these commands from the root. The compatibility environment supplies the Python Anki fixtures.

```sh
pnpm build
pnpm setup:compatibility
node --test apps/api/test/route-boundaries.test.ts
pnpm --filter @orbit/api test
```
