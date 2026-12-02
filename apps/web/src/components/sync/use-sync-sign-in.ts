import { useEffect, useRef, useState } from "react";
import { request } from "../../lib/api";

export interface SignInError {
  message: string;
  field?: "username" | "password";
}

export function useSyncSignIn(close: () => void) {
  const attempt = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SignInError>();

  useEffect(
    () => () => {
      const ticket = attempt.current;
      attempt.current = null;
      if (ticket) void request("cancelSyncSignIn", { ticket }).catch(() => {});
    },
    [],
  );

  async function submit(profile: string, version: string, username: string, password: string) {
    if (attempt.current) return;
    const ticket = crypto.randomUUID().replaceAll("-", "");
    attempt.current = ticket;
    setError(undefined);
    setBusy(true);
    try {
      await request("signInToSync", { profile, version, ticket, username, password });
      if (attempt.current === ticket) close();
    } catch (reason) {
      if (attempt.current === ticket) setError({ message: (reason as Error).message });
    } finally {
      if (attempt.current === ticket) {
        attempt.current = null;
        setBusy(false);
      }
    }
  }

  async function cancel() {
    const ticket = attempt.current;
    if (!ticket) return close();
    try {
      const cancelled = await request("cancelSyncSignIn", { ticket });
      if (cancelled && attempt.current === ticket) {
        attempt.current = null;
        setBusy(false);
        close();
      }
    } catch (reason) {
      if (attempt.current === ticket) setError({ message: (reason as Error).message });
    }
  }
  return { submit, cancel, busy, error, setError };
}
