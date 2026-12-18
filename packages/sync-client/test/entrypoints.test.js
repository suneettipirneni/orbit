import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

test("workers can run the public client without resolving React", async () => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "react" || specifier.startsWith("react/")) {
        throw Error("The imperative client must work without React installed");
      }
      return next(specifier, context);
    },
  });
  try {
    const core = await import("@orbit/sync-client");
    assert.equal("SyncProvider" in core, false);
    const client = core.createSyncClient();
    assert.equal(await client.read({ key: "local", load: () => 42 }), 42);
    client.dispose();
  } finally {
    hooks.deregister();
  }
  const bindings = await import("@orbit/sync-client/react");
  assert.equal(typeof bindings.SyncProvider, "function");
  assert.equal(typeof bindings.useSyncQuery, "function");
});
