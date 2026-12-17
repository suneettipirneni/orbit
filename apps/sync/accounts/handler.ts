import { AsyncLocalStorage } from "node:async_hooks";
import { emailOTP } from "better-auth/plugins/email-otp";
import { bearer } from "better-auth/plugins/bearer";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { betterAuth } from "better-auth";
import { loginMethods, passkeys, removePasskey, signup } from "./passkeys.ts";
import type { Store, registry } from "./approvals.ts";
export type Beta = {
  allows(email: string): boolean;
  send(email: string, code: string): Promise<void>;
};
// Better Auth treats delivery as a background task and can return 200 even
// when the provider rejected the send. Track acceptance per request so two
// overlapping attempts cannot report each other's status. Never store codes.
const delivery = new AsyncLocalStorage<{ accepted: boolean }>();
const sendCode = "/api/auth/email-otp/send-verification-otp";
const verifyCode = "/api/auth/sign-in/email-otp";
const authPaths = new Set([
  sendCode,
  verifyCode,
  "/api/auth/device/code",
  "/api/auth/device/token",
  "/api/auth/device/approve",
  "/api/auth/sign-up/email",
  "/api/auth/sign-in/email",
  "/api/auth/sign-out",
  "/api/auth/revoke-sessions",
  "/api/auth/passkey/generate-register-options",
  "/api/auth/passkey/generate-authenticate-options",
  "/api/auth/passkey/verify-registration",
  "/api/auth/passkey/verify-authentication",
  "/api/auth/passkey/update-passkey",
]);

export function createAuth(
  db: Parameters<typeof betterAuth>[0]["database"],
  url: URL,
  secret: string,
  beta?: Beta,
) {
  return betterAuth({
    appName: "Orbit Sync",
    database: db,
    baseURL: url.origin,
    secret,
    plugins: [
      passkeys(url),
      bearer(),
      ...(beta
        ? [
            emailOTP({
              storeOTP: "hashed",
              expiresIn: 300,
              allowedAttempts: 3,
              async sendVerificationOTP({ email, otp }) {
                const receipt = delivery.getStore();
                if (!receipt || !beta.allows(email)) return;
                await beta.send(email, otp);
                receipt.accepted = true;
              },
            }),
          ]
        : []),
      deviceAuthorization({
        expiresIn: "5m",
        interval: "5s",
        validateClient: (id: string) => id === "orbit-desktop" || id === "orbit-ios",
        verificationUri: url.origin + "/#desktop",
      }),
    ],
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    session: { expiresIn: 30 * 86400, disableSessionRefresh: true },
    rateLimit: { enabled: true, storage: "database" },
    advanced: { cookiePrefix: "orbit", ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
    telemetry: { enabled: false },
  });
}
export const policy =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

// Both servers deliberately expose only this subset of Better Auth. Never
// forward arbitrary browser headers, or a bearer token on a browser route.
export async function handleAccount(
  auth: ReturnType<typeof createAuth>,
  db: Store,
  { collections, authorize, renameDevice }: ReturnType<typeof registry>,
  url: URL,
  req: {
    method: string;
    path: string;
    headers: Headers;
    ip: string;
    beta?: Beta;
    body: () => Promise<string | undefined>;
  },
) {
  const empty = (status: number) => new Response(null, { status });
  const json = (value: unknown) => Response.json(value);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return empty(403);
  const path = req.path;
  const beta = req.beta;
  // Every account operation rechecks membership, including a desktop
  // redeeming a previously issued session after an invitation was removed.
  async function sessionFor(headers: Headers) {
    const session = await auth.api.getSession({ headers });
    if (beta && (!session?.user.emailVerified || !beta.allows(session.user.email))) return null;
    return session;
  }
  // A desktop session uses its own bearer credential. Browser endpoints
  // cannot upgrade a desktop token to a passkey or another desktop session.
  const desktop = req.headers.get("x-orbit-desktop") === "1";
  const exchange = path === "/api/auth/device/code" || path === "/api/auth/device/token";
  if (exchange && !desktop) return empty(403);
  if (
    desktop &&
    (req.headers.get("cookie") ||
      (!exchange &&
        !["/api/account", "/api/access", "/api/devices/rename", "/api/auth/sign-out"].includes(
          path,
        )))
  )
    return empty(403);
  const headers = new Headers();
  if (desktop && !exchange) headers.set("authorization", req.headers.get("authorization") ?? "");
  else if (!desktop) headers.set("cookie", req.headers.get("cookie") ?? "");
  if (req.method === "POST") {
    if (
      origin !== url.origin ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return empty(403);
    const input = await req.body();
    if (input === undefined) return empty(413);
    let command;
    try {
      command = JSON.parse(input);
    } catch {
      return empty(400);
    }
    if (authPaths.has(path)) {
      headers.set("origin", url.origin);
      headers.set("content-type", "application/json");
      headers.set("x-real-ip", req.ip);
      // All browser operations, including challenge issuance, use
      // same-origin POST. Forward options as GET only inside Better Auth.
      const target = new URL(path, url);
      const options = path.startsWith("/api/auth/passkey/generate-");
      let payload = input;
      if (beta && ["/api/auth/sign-in/email", "/api/auth/sign-up/email"].includes(path))
        return empty(403);
      if (path === sendCode || path === verifyCode) {
        if (!beta) return empty(404);
        const email = typeof command?.email === "string" ? command.email.trim().toLowerCase() : "";
        if (!beta.allows(email)) return empty(path === sendCode ? 200 : 400);
        // Earlier public signup accepted unverified addresses. Never let
        // a credential registered before mailbox proof inherit beta access.
        if (db.prepare("SELECT 1 FROM user WHERE lower(email)=? AND emailVerified=0").get(email))
          return empty(409);
        payload =
          path === sendCode
            ? JSON.stringify({ email, type: "sign-in" })
            : JSON.stringify({ email, otp: command.otp, name: email.split("@")[0] });
      }
      if (exchange) {
        // Do not accept a preselected user or extra scopes.
        payload = JSON.stringify({
          client_id: command?.client_id,
          device_code: command?.device_code,
          grant_type: command?.grant_type,
        });
      }
      if (path === "/api/auth/device/approve") {
        if (!(await sessionFor(headers))) return empty(401);
        const code = String(command?.userCode ?? "")
          .trim()
          .toUpperCase();
        if (!/^[A-Z2-9]{8}$/.test(code)) return empty(400);
        // Claim the code with this session before approving it. The
        // public browser endpoint requires an explicit same-origin POST.
        const verify = new URL("/api/auth/device", url);
        verify.searchParams.set("user_code", code);
        const result = await auth.handler(new Request(verify, { headers }));
        if (!result.ok) return empty(result.status);
        const review = (await result.json()) as { status: string; client_id: string };
        if (
          review.status !== "pending" ||
          !["orbit-desktop", "orbit-ios"].includes(review.client_id)
        )
          return empty(403);
        payload = JSON.stringify({ userCode: code });
      }
      if (path.startsWith("/api/auth/passkey/")) {
        const session = await sessionFor(headers);
        if (
          beta &&
          !session &&
          !path.endsWith("authentication") &&
          !path.endsWith("authenticate-options")
        )
          return empty(403);
        if (path.endsWith("authentication") || path.endsWith("authenticate-options")) {
          if (session) return empty(409);
        } else {
          if (session && Date.now() - session.session.createdAt.getTime() > 60 * 60 * 1000)
            return empty(403);
          if (path.endsWith("register-options")) {
            if (!session) {
              const parsed = signup.safeParse(command?.signup);
              if (!parsed.success) return empty(401);
              target.searchParams.set("context", JSON.stringify(parsed.data));
            } else if (command?.signup) return empty(409);
          } else if (path.endsWith("verify-registration")) {
            payload = JSON.stringify({ response: command?.response, createSession: !session });
          } else if (typeof command?.name !== "string" || command.name.length > 60)
            return empty(400);
        }
      }
      if (path === "/api/auth/revoke-sessions") {
        const current = await sessionFor(headers);
        if (!current) return empty(401);
        // Invalidate outstanding approvals before ending every session.
        // Otherwise a desktop waiting to poll could still sign back in.
        db.prepare("DELETE FROM deviceCode WHERE userId=?").run(current.user.id);
      }
      const dispatch = () =>
        auth.handler(
          new Request(target, options ? { headers } : { method: "POST", headers, body: payload }),
        );
      if (path === sendCode) {
        const receipt = { accepted: false };
        const result = await delivery.run(receipt, dispatch);
        return empty(result.ok && !receipt.accepted ? 503 : result.status);
      }
      const response = await dispatch();
      if (exchange)
        return new Response(await response.text(), {
          status: response.status,
          headers: { "content-type": "application/json" },
        });
      // Keep the cookie for a retry if the session store could not
      // complete sign-out. A cookie deletion alone cannot stop a relay.
      if (path === "/api/auth/sign-out" && response.ok && (await auth.api.getSession({ headers })))
        return empty(503);
      const result = options && response.ok ? json(await response.json()) : empty(response.status);
      for (const cookie of response.headers.getSetCookie())
        result.headers.append("set-cookie", cookie);
      return result;
    }
    const session = await sessionFor(headers);
    if (!session) return empty(401);
    const account = { userId: session.user.id, sessionId: session.session.id };
    if (path === "/api/passkeys/remove") {
      if (Date.now() - session.session.createdAt.getTime() > 60 * 60 * 1000) return empty(403);
      if (typeof command?.id !== "string" || !removePasskey(db, account.userId, command.id))
        return empty(409);
      return empty(204);
    }
    if (path !== "/api/access" && path !== "/api/devices/rename") return empty(404);
    if (typeof command?.collection !== "string" || typeof command.device !== "string")
      return empty(400);
    if (path === "/api/devices/rename") {
      if (typeof command.name !== "string" || command.name.length > 60) return empty(400);
      if (!(await renameDevice(account, command.collection, command.device, command.name.trim())))
        return empty(404);
      return empty(204);
    }
    if (typeof command.enable !== "boolean") return empty(400);
    if (!(await authorize(account, command.collection, command.device, command.enable)))
      return empty(404);
    return empty(204);
  }
  if (req.method === "GET" && path === "/api/account") {
    const session = await sessionFor(headers);
    if (!session) return empty(401);
    const { id, email, name } = session.user;
    return json({
      id,
      email,
      name,
      ...(beta ? { canProvision: true } : {}),
      ...loginMethods(db, id),
      collections: await collections({ userId: id, sessionId: session.session.id }),
    });
  }
  return empty(404);
}
