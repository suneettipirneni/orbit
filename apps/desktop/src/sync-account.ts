import { provisionSync } from "./provision-sync.ts";
import { dialog, ipcMain, safeStorage, shell, type BrowserWindow } from "electron";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Call, AccountAction, AccountPreferences, SyncAccount } from "@orbit/contracts";

type Login = { origin: string; token: string };
type Challenge = { origin: string; code: string; secret: string; expires: number };
const clientId = "orbit-desktop";

function accountOrigin(value: string) {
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

function request(origin: string, path: string, body?: object, token?: string) {
  return fetch(origin + "/api/" + path, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      origin,
      "x-orbit-desktop": "1",
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function save(path: string, data: Buffer | string) {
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

export function installSyncAccount(
  window: BrowserWindow,
  workspace: string,
  folder: string,
  { path, key }: ReturnType<typeof accountFile>,
  call: Call,
  defer: (work: () => Promise<string>) => void,
) {
  let login: Login | undefined;
  let challenge: Challenge | undefined;
  let memoryOnly = false;
  const config = join(folder, "orbit-sync.json");
  let device: string | undefined;
  let pairedOrigin: string | undefined;
  if (existsSync(config)) {
    const { token, url } = JSON.parse(readFileSync(config, "utf8"));
    // Only the hosted path guarantees the account page is on this origin.
    // A self-hosted Rust relay may use a separate account server.
    if (typeof url === "string" && /^https:\/\/[^/]+\/c\/[a-f0-9]{64}\/v1\/changes$/.test(url))
      pairedOrigin = new URL(url).origin;
    device = createHash("sha256").update(token).digest("hex").slice(0, 16);
  }
  const invitation = join(folder, "join.orbit");
  const status = (): AccountPreferences => ({
    device,
    invitation: !!device && existsSync(invitation),
    origin: login?.origin ?? challenge?.origin ?? pairedOrigin,
    code: challenge?.code,
    memoryOnly,
  });
  async function forget() {
    if (existsSync(path)) await unlink(path);
    login = undefined;
    memoryOnly = false;
  }
  async function remember(session: Login) {
    login = session;
    memoryOnly = true;
    try {
      if (
        !(await safeStorage.isAsyncEncryptionAvailable()) ||
        (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text")
      )
        return;
      await save(path, await safeStorage.encryptStringAsync(JSON.stringify({ ...session, key })));
      memoryOnly = false;
    } catch {
      // Keep this session in memory if the OS key store is locked.
    }
  }
  async function run(input: AccountAction): Promise<AccountPreferences> {
    if (!login && existsSync(path)) {
      const saved = JSON.parse((await safeStorage.decryptStringAsync(await readFile(path))).result);
      if (saved.key !== key || typeof saved.token !== "string") throw Error("Invalid session.");
      login = { origin: accountOrigin(saved.origin), token: saved.token };
    }
    if (challenge && Date.now() >= challenge.expires) {
      challenge = undefined;
      if (input.action === "poll" || input.action === "verify")
        return { ...status(), error: "That code expired. Start sign-in again." };
    }
    if (input.action === "begin" && !login) {
      let origin;
      try {
        origin = accountOrigin(input.origin);
      } catch {
        return {
          ...status(),
          error: "Enter an HTTPS server address without a path, or use http://localhost:4182.",
        };
      }
      const response = await request(origin, "auth/device/code", { client_id: clientId });
      if (!response.ok) throw Error("Sign-in unavailable.");
      const data = await response.json();
      if (!/^[A-Z2-9]{8}$/.test(data.user_code) || typeof data.device_code !== "string")
        throw Error("Invalid code.");
      challenge = {
        origin,
        code: data.user_code,
        secret: data.device_code,
        expires: Date.now() + 300000,
      };
    }
    if (input.action === "cancel") challenge = undefined;
    if (input.action === "verify" && challenge)
      await shell.openExternal(challenge.origin + "/#desktop");
    if (input.action === "poll" && challenge) {
      const { origin, secret } = challenge;
      const response = await request(origin, "auth/device/token", {
        client_id: clientId,
        device_code: secret,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      });
      const data = await response.json();
      if (["authorization_pending", "slow_down"].includes(data.error)) return status();
      challenge = undefined;
      if (!response.ok || typeof data.access_token !== "string")
        return { ...status(), error: "Sign-in expired or declined. Try again." };
      await remember({ origin, token: data.access_token });
    }
    if (!login) return status();
    const { origin, token } = login;
    if (input.action === "signOut") {
      const response = await request(origin, "auth/sign-out", {}, token);
      if (!response.ok && response.status !== 401) throw Error("Sign-out failed.");
      await forget();
      return status();
    }
    if (input.action === "passkeys") await shell.openExternal(origin + "/#security");
    if (input.action === "change") {
      const change = input.change;
      const response = await request(
        origin,
        "name" in change ? "devices/rename" : "access",
        change,
        token,
      );
      if (!response.ok && response.status !== 401)
        return { ...status(), error: "Access has changed. Refresh your devices and try again." };
    }
    const response = await request(origin, "account", undefined, token);
    if (response.status === 401) {
      await forget();
      return { ...status(), error: "Your session ended. Sign in again to manage devices." };
    }
    if (!response.ok) throw Error("Unable to read account.");
    const account: SyncAccount = await response.json();
    if (
      typeof account.name !== "string" ||
      typeof account.email !== "string" ||
      !Array.isArray(account.collections) ||
      !Array.isArray(account.keys)
    )
      throw Error("Invalid account.");
    if (input.action === "provision" && account.canProvision && !device && !existsSync(config)) {
      // Use the same guarded close as a profile switch. A canceled quit,
      // unsaved changes or an engine failure must never start enrollment.
      const session = login;
      defer(async () => {
        window.setProgressBar(2);
        window.setTitle("Preparing Orbit Sync…");
        const name = await provisionSync(folder, dirname(path), session, (done, total) => {
          window.setProgressBar(done / total);
          window.setTitle("Setting up Orbit Sync · " + done + " of " + total);
        });
        // Carry the account into the new profile using its own OS-bound
        // identity. The source profile no longer needs this local session.
        if (!memoryOnly)
          try {
            const target = accountFile(join(dirname(folder), name), dirname(path));
            await save(
              target.path,
              await safeStorage.encryptStringAsync(JSON.stringify({ ...session, key: target.key })),
            );
            await forget();
          } catch {
            // The collection is already live. A locked keychain only means
            // the user must sign in again to manage its grants.
          }
        return name;
      });
    }
    if (input.action === "exportInvitation" && device && existsSync(invitation)) {
      const choice = await dialog.showSaveDialog(window, {
        defaultPath: "join.orbit",
        title: "Save private Orbit invitation",
      });
      if (!choice.canceled && choice.filePath)
        await writeFile(choice.filePath, await readFile(invitation), { flag: "wx", mode: 0o600 });
    }
    return { ...status(), account };
  }
  // Keep redemption and sign-out ordered across settings remounts. Only the
  // trusted workspace gets a narrow bridge, never a general HTTP client.
  let queue = Promise.resolve();
  window.once("closed", () => ipcMain.removeHandler("orbit:account"));
  ipcMain.handle(
    "orbit:account",
    (event, input: AccountAction | { action: "pause"; paused?: boolean }) => {
      if (
        window.isDestroyed() ||
        event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== workspace
      )
        throw Error("Only the workspace can manage sync.");
      // The preference belongs to this profile, independent of login,
      // token refresh and any slow account server request in the queue.
      if (input.action === "pause") return call("orbitPause", { paused: input.paused });
      const result = queue
        .then(() => run(input))
        .catch(() => ({
          ...status(),
          error: "Couldn’t reach your account. Check your server and try again.",
        }));
      queue = result.then(() => {});
      return result;
    },
  );
}
