import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountFile, accountOrigin, saveLogin, loadLogin } from "../src/account-storage.ts";

const login = { origin: "https://example.test", token: "test-session" };
// Exercise the file boundary without touching the user's OS key store.
const storage: Parameters<typeof saveLogin>[2] = {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => "gnome_libsecret",
  encryptStringAsync: async (value) => Buffer.from(value),
  decryptStringAsync: async (bytes) => ({ result: bytes.toString(), shouldReEncrypt: false }),
};

test("a renamed profile retains its login but reusing its name does not", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "orbit-login-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "one");
  await mkdir(folder);
  const file = accountFile(folder, root);
  assert.equal(await saveLogin(file, login, storage), "saved");
  const moved = join(root, "renamed");
  await rename(folder, moved);
  assert.deepEqual(await loadLogin(accountFile(moved, root), storage), login);
  await mkdir(folder);
  const replacement = accountFile(folder, root);
  assert.notEqual(replacement.path, file.path);
  await assert.rejects(loadLogin({ ...replacement, path: file.path }, storage), /Invalid session/);
});

test("an unavailable or locked key store leaves no saved login", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "orbit-login-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = accountFile(root, root);
  assert.equal(
    await saveLogin(file, login, { ...storage, isAsyncEncryptionAvailable: async () => false }),
    "memory",
  );
  assert.equal(
    await saveLogin(file, login, {
      ...storage,
      encryptStringAsync: async () => {
        throw Error("locked");
      },
    }),
    "memory",
  );
  assert.equal(existsSync(file.path), false);
});
test("stored accounts accept bare HTTPS origins and local development servers", () => {
  assert.equal(accountOrigin(" http://localhost:4182/ "), "http://localhost:4182");
  assert.throws(() => accountOrigin("http://example.test"));
  assert.throws(() => accountOrigin("https://example.test/path"));
});
