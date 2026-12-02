import type { Commands } from "@orbit/contracts";
import { rmSync } from "node:fs";
import type { SyncContext } from "./context.ts";
import { auth, updatedPreferences, validateEndpoint } from "./profile.ts";
type Input<C extends keyof Commands> = Commands[C]["input"];
const statusLabels = {
  NO_CHANGES: "Up to date",
  NORMAL_SYNC: "Changes to sync",
  FULL_SYNC: "Full sync required",
} as const;
function code(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code;
}

export function syncAccount(ctx: SyncContext, start: () => void) {
  const { core, store, requireIdle, jobs, startTicks, state, notify } = ctx;
  let signInTicket: string | undefined;
  async function signIn(input: Input<"signInToSync">): Promise<"signedIn" | "cancelled"> {
    requireIdle();
    const p = store.check(input);
    if (p.hkey) throw Error("The profile or sync account changed. Reopen sign-in.");
    validateEndpoint(p.endpoint);
    const username = input.username.trim();
    if (!username || !input.password || !input.ticket)
      throw Error("Enter an account and password.");
    signInTicket = input.ticket;
    startTicks();
    try {
      const result = await jobs.run("signin", () =>
        core.invokeAsync<{ hkey: string }>("SyncLogin", {
          username,
          password: input.password,
          ...(p.endpoint && { endpoint: p.endpoint }),
        }),
      );
      if (state.closing || state.quitting || signInTicket !== input.ticket) return "cancelled";
      const latest = store.check(input);
      if (latest.hkey || !result.hkey)
        throw Error("The profile or sync account changed. Reopen sign-in.");
      store.write({ ...latest, account: username, hkey: result.hkey, currentEndpoint: "" });
    } catch (error) {
      if (
        state.closing ||
        state.quitting ||
        signInTicket !== input.ticket ||
        code(error) === "ANKI_INTERRUPTED"
      )
        return "cancelled";
      if (code(error) === "ANKI_SYNC_AUTH_ERROR")
        throw Error("The account or password was incorrect.");
      if (code(error))
        throw Error(
          "Could not sign in. Check the sync server and your connection, then try again.",
        );
      throw error;
    } finally {
      signInTicket = undefined;
    }
    start();
    return "signedIn";
  }
  async function checkStatus() {
    requireIdle();
    const p = store.read();
    const credentials = auth(p);
    const result = await jobs.run("status", () =>
      core.invokeAsync<{ required: keyof typeof statusLabels; newEndpoint?: string }>(
        "SyncStatus",
        credentials,
      ),
    );
    if (state.closing || JSON.stringify(p) !== JSON.stringify(store.read()))
      throw Error("The sync account changed. Check status again.");
    if (result.newEndpoint) {
      validateEndpoint(result.newEndpoint);
      store.write({ ...p, currentEndpoint: result.newEndpoint });
    }
    return { status: statusLabels[result.required], checked: Date.now() };
  }
  function changeSettings(input: Input<"saveSyncSettings"> | Input<"disconnectSyncAccount">) {
    requireIdle();
    const previous = store.check(input);
    const next = updatedPreferences(previous, "settings" in input ? input.settings : undefined);
    if (previous.hkey && !next.hkey) rmSync(core.mediaDirectory + ".db2", { force: true });
    if ("fullSync" in input && input.fullSync) {
      const now = Date.now();
      core.query("UPDATE col SET scm=max(scm+1,ls+1,?),mod=max(mod+1,ls+1,?)", [now, now]);
    }
    store.write(next);
    notify("refresh");
  }

  return {
    signInToSync: signIn,
    cancelSyncSignIn({ ticket }: Input<"cancelSyncSignIn">) {
      if (ticket !== signInTicket || jobs.active?.kind !== "signin") return false;
      signInTicket = undefined;
      jobs.stop();
      return true;
    },
    saveSyncSettings: changeSettings,
    disconnectSyncAccount: changeSettings,

    checkSyncStatus: checkStatus,
  };
}
