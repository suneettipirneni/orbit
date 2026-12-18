import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import type { SyncAccount as Account } from "@orbit/contracts";
export type { Account };
export type Run = (work: () => Promise<unknown>, message?: string) => Promise<boolean>;

export async function loadAccount(
  setEmailMode?: (enabled: boolean) => void,
): Promise<Account | null> {
  const response = await fetch("/api/account", { cache: "no-store" });
  setEmailMode?.(response.headers.get("orbit-sign-in") === "email-code");
  if (response.status === 401) return null;
  if (!response.ok) throw Error("Couldn’t load your account. Check your connection and refresh.");
  return response.json();
}

export async function post(route: string, body: object = {}) {
  const response = await fetch("/api/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.ok) return response;
  if (response.status === 429) throw Error("Too many attempts. Wait a minute and try again.");
  if (route === "auth/sign-in/email-otp")
    throw Error("Check your email code or request a new one.");
  if (route === "auth/email-otp/send-verification-otp")
    throw Error(
      response.status === 409
        ? "This address has an older unverified account. Contact the beta host."
        : "Couldn’t send a code. Try again later.",
    );
  if (route === "auth/device/approve")
    throw Error("Check the code in Orbit. Start sign-in again if the code has expired.");
  if (response.status === 403) throw Error("Sign out and sign back in to manage passkeys.");
  if (route === "auth/sign-in/email") throw Error("Check your email and password and try again.");
  if (
    route === "auth/sign-up/email" ||
    (response.status === 409 && route.endsWith("register-options"))
  )
    throw Error("Couldn’t create an account. Check your email or sign in if you already have one.");
  if (route.startsWith("auth/passkey"))
    throw Error("Passkey verification failed. Try again or use another sign-in method.");
  if (response.status === 401) throw Error("Your session ended. Sign in again.");
  if (response.status === 404) throw Error("Access has changed. Refresh to see current devices.");
  throw Error("Couldn’t save this change. Refresh and try again.");
}

export const supportsPasskeys =
  browserSupportsWebAuthn() && !/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname);

export async function register(signup?: { name: string; email: string }) {
  const options = await post("auth/passkey/generate-register-options", { signup });
  const response = await startRegistration({ optionsJSON: await options.json() });
  await post("auth/passkey/verify-registration", { response });
}
export async function authenticate() {
  const options = await post("auth/passkey/generate-authenticate-options");
  const response = await startAuthentication({ optionsJSON: await options.json() });
  await post("auth/passkey/verify-authentication", { response });
}
