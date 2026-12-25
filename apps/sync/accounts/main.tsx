import { EmailSignIn } from "./email-sign-in";
import "./account.css";
import { FieldSet } from "@orbit/ui/components/ui/field";
import { Button } from "@orbit/ui/button";
import { Avatar, AvatarFallback } from "@orbit/ui/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@orbit/ui/components/ui/tabs";
import { Fingerprint, LogOut, MonitorSmartphone, X } from "lucide-react";
import { useTimeout, useAsyncRead } from "@orbit/react-hooks";
import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { loadAccount, post, type Account, type Run } from "./client";
import { Devices } from "@orbit/ui/components/sync-devices";
import { Security, SignIn, DesktopApproval } from "./security";

const theme = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  document.documentElement.dataset.theme = theme.matches ? "dark" : "light";
}
applyTheme();
theme.addEventListener("change", applyTheme);
const sessions = new BroadcastChannel("orbit-account");
sessions.onmessage = () => location.reload();
const brand = (
  <div className="flex items-center gap-1.5 text-page">
    <img src="/icon.svg" alt="" className="size-9" />
    Orbit Sync
  </div>
);

async function readSession() {
  let emailMode = false;
  const account = await loadAccount((enabled) => {
    emailMode = enabled;
  });
  return { account, emailMode };
}
export function App() {
  const initial = useAsyncRead(readSession, null);
  const emailMode = initial.data?.emailMode;
  const [updated, setAccount] = useState<Account | null>();
  const account = updated === undefined ? initial.data?.account : updated;
  const [hash, setHash] = useState(location.hash);
  useEventListener("window", "hashchange", () => setHash(location.hash));
  function home() {
    history.replaceState(null, "", "/");
    setHash("");
  }
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean }>();
  useTimeout(notice, notice && !notice.error ? 4500 : null, () => setNotice(undefined));
  const feedback =
    notice ??
    (initial.error && updated === undefined
      ? { error: true, message: "Couldn’t load your account. Reload to try again." }
      : undefined);
  const run: Run = async (work, message) => {
    if (busy) return false;
    return execute(work, message).finally(() => setBusy(false));
  };
  const execute: Run = async (work, message) => {
    setBusy(true);
    setNotice(undefined);
    try {
      await work();
      const updated = await loadAccount();
      if (!updated && account?.id && hash !== "#desktop") home();
      if (account?.id !== updated?.id) sessions.postMessage("changed");
      setAccount(updated);
      if (message) setNotice({ message });
      return true;
    } catch (error) {
      const reason = error instanceof Error ? error : undefined;
      const cancelled = reason?.name === "NotAllowedError" || reason?.name === "AbortError";
      setNotice({
        error: true,
        message: cancelled
          ? "Passkey request canceled. Try again when you’re ready."
          : reason?.name === "Error"
            ? reason.message
            : "Couldn’t finish the request. Check your connection and try again.",
      });
      if (account) setAccount(await loadAccount().catch(() => account));
      return false;
    }
  };
  return (
    <>
      <FieldSet disabled={busy} aria-busy={busy} className="block min-w-0">
        {account && hash === "#desktop" ? (
          <DesktopApproval account={account} run={run} done={home} />
        ) : account ? (
          <Tabs
            key={hash}
            defaultValue={hash === "#security" ? "security" : "devices"}
            className="gap-0"
          >
            <header className="border-b border-line bg-surface">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 px-4 sm:px-8">
                {brand}
                <TabsList
                  aria-label="Account sections"
                  className="order-last mb-3 w-full sm:order-none sm:mb-0 sm:w-fit"
                >
                  <TabsTrigger value="devices" className="px-3">
                    <MonitorSmartphone />
                    Devices
                  </TabsTrigger>
                  <TabsTrigger value="security" className="px-3">
                    <Fingerprint />
                    Account
                  </TabsTrigger>
                </TabsList>
                <div className="ml-auto flex h-15 items-center gap-2">
                  <Avatar className="hidden sm:flex">
                    <AvatarFallback className="bg-selected text-primary">
                      {account.name.slice(0, 1).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden max-w-44 truncate font-medium md:block">
                    {account.name}
                  </span>
                  <Button variant="ghost" onClick={() => void run(() => post("auth/sign-out"))}>
                    <LogOut />
                    Sign out
                  </Button>
                </div>
              </div>
            </header>
            <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-8 sm:py-10">
              <TabsContent value="devices">
                <Devices
                  account={account}
                  refresh={() => void run(async () => {}, "Device list refreshed.")}
                  change={(change, message) =>
                    run(() => post("name" in change ? "devices/rename" : "access", change), message)
                  }
                />
              </TabsContent>
              <TabsContent value="security">
                <Security account={account} run={run} />
              </TabsContent>
            </main>
          </Tabs>
        ) : (
          <main className="px-4 pt-[10vh]">
            <div className="mb-5 flex justify-center">{brand}</div>
            {account === null ? (
              emailMode ? (
                <EmailSignIn run={run} />
              ) : (
                <SignIn run={run} />
              )
            ) : (
              !feedback && (
                <p role="status" className="text-center">
                  Loading…
                </p>
              )
            )}
          </main>
        )}
      </FieldSet>
      {feedback && (
        <div
          role={feedback.error ? "alert" : "status"}
          className="fixed inset-x-4 bottom-4 z-50 mx-auto flex w-fit max-w-md items-center gap-3 rounded-xl border border-line bg-raised py-2 pr-2 pl-4 shadow-popover"
        >
          <p className={feedback.error ? "text-destructive" : undefined}>{feedback.message}</p>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Dismiss"
            onClick={() => setNotice(undefined)}
          >
            <X />
          </Button>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
