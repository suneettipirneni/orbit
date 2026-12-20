import { useButtonAction, withCleanup } from "@orbit/react-hooks";
import { useRef, useState } from "react";
import { request } from "../../lib/api";

export interface SignInError {
  /** Text to present to the user. */
  message: string;
  /** Field to display or modify. */
  field?: "username" | "password";
}

export function useSyncSignIn(close: () => void) {
  const attempt = useRef<string | null>(null);
  const { pending: busy, run } = useButtonAction();
  const [error, setError] = useState<SignInError>();

  async function submit(profile: string, version: string, username: string, password: string) {
    return run(async (signal) => {
      const ticket = crypto.randomUUID().replaceAll("-", "");
      attempt.current = ticket;
      signal.addEventListener(
        "abort",
        () => {
          if (attempt.current !== ticket) return;
          attempt.current = null;
          void request("cancelSyncSignIn", { ticket }).catch(() => {});
        },
        { once: true },
      );
      setError(undefined);

      await withCleanup(
        async () => {
          try {
            await request("signInToSync", { profile, version, ticket, username, password }, signal);
            if (attempt.current === ticket) close();
          } catch (reason) {
            if (attempt.current === ticket) setError({ message: (reason as Error).message });
          }
        },
        () => {
          if (attempt.current === ticket) {
            attempt.current = null;
          }
        },
      );
    });
  }

  async function cancel() {
    const ticket = attempt.current;
    if (!ticket) return close();
    try {
      const cancelled = await request("cancelSyncSignIn", { ticket });
      if (cancelled && attempt.current === ticket) {
        attempt.current = null;

        close();
      }
    } catch (reason) {
      if (attempt.current === ticket) setError({ message: (reason as Error).message });
    }
  }
  return { submit, cancel, busy, error, setError };
}
