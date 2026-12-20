import { createHash, randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Login } from "../../../packages/study-sync/src/provision/index.ts";

export function accountOrigin(value: string) {
  const url = new URL(value.trim());
  if (
    url.href !== url.origin + "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("Use the HTTPS address of your account server, or HTTP on localhost.");
  return url.origin;
}

async function save(path: string, data: Buffer) {
  const tmp = path + "." + randomUUID();
  await writeFile(tmp, data, { flag: "wx", mode: 0o600 });
  await rename(tmp, path);
}

// A profile rename should keep its preferences. Reusing a deleted profile's
// name must never recover the previous user's signed-in session.
export function accountFile(folder: string, userData: string) {
  const stat = statSync(folder, { bigint: true });
  const key = createHash("sha256")
    .update([stat.dev, stat.ino, stat.birthtimeNs].join(":"))
    .digest("hex");
  return { path: join(userData, "sync-" + key), key };
}

export type AccountFile = ReturnType<typeof accountFile>;
type Storage = Pick<
  Electron.SafeStorage,
  | "encryptStringAsync"
  | "decryptStringAsync"
  | "isAsyncEncryptionAvailable"
  | "getSelectedStorageBackend"
>;

export async function loadLogin({ path, key }: AccountFile, storage: Storage): Promise<Login> {
  const { result } = await storage.decryptStringAsync(await readFile(path));
  const saved: unknown = JSON.parse(result);
  if (
    !saved ||
    typeof saved !== "object" ||
    !("key" in saved) ||
    saved.key !== key ||
    !("origin" in saved) ||
    typeof saved.origin !== "string" ||
    !("token" in saved) ||
    typeof saved.token !== "string"
  )
    throw Error("Invalid session.");
  return { origin: accountOrigin(saved.origin), token: saved.token };
}

// Both initial sign-in and profile migration must use the destination
// profile's identity. Never persist a login with a plaintext fallback.
export async function saveLogin(
  { path, key }: AccountFile,
  login: Login,
  storage: Storage,
): Promise<"memory" | "saved"> {
  try {
    if (
      !(await storage.isAsyncEncryptionAvailable()) ||
      (process.platform === "linux" && storage.getSelectedStorageBackend() === "basic_text")
    )
      return "memory";
    await save(path, await storage.encryptStringAsync(JSON.stringify({ ...login, key })));
    return "saved";
  } catch {
    // A locked key store leaves the current session usable until exit.
    return "memory";
  }
}
