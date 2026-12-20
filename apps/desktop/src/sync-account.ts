import { provisionSync } from "./provision-sync.ts";
import { desktopCode } from "./pairing.ts";
import { scanInvitation } from "../../../packages/study-sync/src/provision/pairing.ts";
import { joinReplica } from "../../sync/join.ts";
import { ipcMain, safeStorage, shell, type BrowserWindow } from "electron";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Call, AccountAction, AccountPreferences, SyncAccount } from "@orbit/contracts";

import {
  type Login,
  type Challenge,
  beginLogin,
  pollLogin,
  request,
} from "../../../packages/study-sync/src/provision/index.ts";
import {
  accountFile,
  accountOrigin,
  loadLogin,
  saveLogin,
  type AccountFile,
} from "./account-storage.ts";

type SignIn =
  | { kind: "signedOut" }
  | { kind: "pending"; challenge: Challenge }
  | { kind: "signedIn"; login: Login; storage: "memory" | "saved" };

export function installSyncAccount(
  window: BrowserWindow,
  workspace: string,
  folder: string,
  file: AccountFile,
  call: Call,
  defer: (work: () => Promise<string>) => void,
) {
  const { path } = file;
  let signIn: SignIn = { kind: "signedOut" };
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
    origin:
      signIn.kind === "signedIn"
        ? signIn.login.origin
        : signIn.kind === "pending"
          ? signIn.challenge.origin
          : pairedOrigin,
    code: signIn.kind === "pending" ? signIn.challenge.code : undefined,
    memoryOnly: signIn.kind === "signedIn" && signIn.storage === "memory",
  });
  async function forget() {
    if (existsSync(path)) await unlink(path);
    signIn = { kind: "signedOut" };
  }
  async function run(input: AccountAction): Promise<AccountPreferences> {
    if (input.action === "join" && !device && !existsSync(config)) {
      const invite = scanInvitation(input.code);
      const name = "Orbit Sync (" + invite.manifest.slice(0, 12) + ")";
      defer(async () => {
        window.setTitle("Pairing with Orbit…");
        window.setProgressBar(2);
        await joinReplica(invite, join(dirname(folder), name));
        return name;
      });
      return status();
    }
    if (signIn.kind === "signedOut" && existsSync(path)) {
      signIn = { kind: "signedIn", login: await loadLogin(file, safeStorage), storage: "saved" };
    }
    if (signIn.kind === "pending" && Date.now() >= signIn.challenge.expires) {
      signIn = { kind: "signedOut" };
      if (input.action === "poll" || input.action === "verify")
        return { ...status(), error: "That code expired. Start sign-in again." };
    }
    if (input.action === "begin" && signIn.kind !== "signedIn") {
      let origin;
      try {
        origin = accountOrigin(input.origin);
      } catch {
        return {
          ...status(),
          error: "Enter an HTTPS server address without a path, or use http://localhost:4182.",
        };
      }
      signIn = { kind: "pending", challenge: await beginLogin(origin, "orbit-desktop") };
    }
    if (signIn.kind === "pending") {
      const { challenge } = signIn;
      if (input.action === "cancel") signIn = { kind: "signedOut" };
      if (input.action === "verify") await shell.openExternal(challenge.origin + "/#desktop");
      if (input.action === "poll") {
        const login = await pollLogin(challenge);
        if (!login) return status();
        signIn = { kind: "signedIn", login, storage: await saveLogin(file, login, safeStorage) };
      }
    }
    if (signIn.kind !== "signedIn") return status();
    const { login } = signIn;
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
      const session = signIn;
      defer(async () => {
        window.setProgressBar(2);
        window.setTitle("Preparing Orbit Sync…");
        const name = await provisionSync(folder, dirname(path), session.login, (done, total) => {
          window.setProgressBar(done / total);
          window.setTitle("Setting up Orbit Sync · " + done + " of " + total);
        });
        // Carry the account into the new profile using its own OS-bound
        // identity. The source profile no longer needs this local session.
        if (session.storage === "saved" && session === signIn)
          try {
            const target = accountFile(join(dirname(folder), name), dirname(path));
            if (
              (await saveLogin(target, session.login, safeStorage)) === "saved" &&
              session === signIn
            )
              await forget();
          } catch {
            // The collection is already live. A locked keychain only means
            // the user must sign in again to manage its grants.
          }
        return name;
      });
    }
    if (input.action === "showCode" && device && existsSync(invitation)) {
      return { ...status(), account, pairing: await desktopCode(folder, login, account) };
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
