import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cardNetworkCommands } from "../src/native/card-network.ts";

test("domain approvals start offline, persist locally, reject stale saves and can be revoked", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "orbit-network-policy-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const commands = cardNetworkCommands("Personal", directory);
  assert.deepEqual(commands.cardNetworkSettings(), { profile: "Personal", domains: [] });
  commands.saveCardNetworkSettings({
    profile: "Personal",
    previous: [],
    domains: [" api.example.com ", "API.EXAMPLE.COM"],
  });
  assert.deepEqual(cardNetworkCommands("Personal", directory).cardNetworkSettings().domains, [
    "api.example.com",
  ]);
  assert.throws(
    () => commands.saveCardNetworkSettings({ profile: "Other", previous: [], domains: [] }),
    /profile changed/,
  );
  assert.throws(
    () =>
      commands.saveCardNetworkSettings({
        profile: "Personal",
        previous: [],
        domains: ["new.example.com"],
      }),
    /domains changed/,
  );
  commands.saveCardNetworkSettings({
    profile: "Personal",
    previous: ["api.example.com"],
    domains: [],
  });
  assert.deepEqual(commands.cardNetworkSettings().domains, []);
});

test("approvals reject schemes, credentials, paths, wildcards, ports and local addresses", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "orbit-network-validation-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const commands = cardNetworkCommands("Personal", directory);
  for (const domain of [
    "https://example.com",
    "user@example.com",
    "example.com/path",
    "*.example.com",
    "example.com:443",
    "127.0.0.1",
    "[::1]",
    "localhost",
    "host.local",
    "host.localhost",
    "example.com?x",
    "example.com#x",
    "",
    "example.com\\evil",
  ]) {
    assert.throws(
      () =>
        commands.saveCardNetworkSettings({ profile: "Personal", previous: [], domains: [domain] }),
      Error,
      domain,
    );
    assert.deepEqual(commands.cardNetworkSettings().domains, []);
  }
});
