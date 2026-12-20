# Orbit contracts

`@orbit/contracts` defines the messages shared by Orbit's renderers, hosts and collection owner. [Commands](src/index.ts) combines feature interfaces into a map. The generic `Call` type pairs each command name with its input and asynchronous result.

## Deck names and artwork

Use [deck paths](src/deck-path.ts) for human-readable hierarchy names. A deck named `Bio` contains `Bio::Cells`, while `Biology` is a separate root. Organize accepts a single leaf name. Creation accepts a full path and checks availability in the [collection](../collection/src/deck-name.ts).

[Deck artwork](src/deck-art.ts) defines the shared editor choices, labels and fallback order. Compare explicit overrides with `deckArtChanged` before saving. A user can reset a cover to inherit future parent changes even when the two covers look identical today.

## Reuse a command

[BrowserCommands](src/browser.ts) defines a configurable page size for the compact browser. The grid has a fixed page size. Deriving the input from the command keeps that distinction visible to callers.

```ts
import type { Call, Commands } from "@orbit/contracts";

export function firstGridPage(call: Call, query: string) {
  const input: Commands["browseCardGrid"]["input"] = { query, scope: "all", page: 0 };
  return call("browseCardGrid", input);
}
```

## Add a command

1. Add the input and output to the owning feature interface. For a new feature, include its interface in [Commands](src/index.ts). Check [package exports](package.json) before introducing a new public import path.
2. Implement the operation in the [collection owner](../collection/src/native/owner.ts) or the appropriate [desktop handler](../../apps/desktop/src/command-handlers.ts).
3. Decide whether the renderer needs access. The [API dispatcher](../../apps/api/src/dispatch.ts) only exposes explicitly routed commands. Validate incoming JSON at runtime. For example, [browser search](../../apps/api/src/browser-search.ts) accepts `browseCardGrid` and calls `cardGridSource` internally.

From the repository root, run `pnpm --filter @orbit/contracts test` for [boundary tests](test/boundaries.test.ts) and `pnpm check` to catch incompatible changes in consumers.
