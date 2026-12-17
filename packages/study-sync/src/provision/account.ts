// Both native apps use the same bearer-only API. The historical header
// distinguishes installed apps from cookie-authenticated browser requests.
export type Login = { origin: string; token: string };
export type Challenge = {
  origin: string;
  code: string;
  secret: string;
  expires: number;
  client: "orbit-ios" | "orbit-desktop";
};
export function send(
  origin: string,
  path: string,
  method: string,
  body?: string | Uint8Array,
  token?: string,
) {
  return fetch(origin + "/api/" + path, {
    method,
    body: typeof body === "string" ? body : body && new Uint8Array(body).buffer,
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout?.(60000),
    headers: {
      origin,
      "x-orbit-desktop": "1",
      "content-type": body instanceof Uint8Array ? "application/octet-stream" : "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
  });
}
export function request(origin: string, path: string, body?: object, token?: string) {
  return send(origin, path, body ? "POST" : "GET", body ? JSON.stringify(body) : undefined, token);
}
export async function beginLogin(origin: string, client: Challenge["client"]): Promise<Challenge> {
  const response = await request(origin, "auth/device/code", { client_id: client });
  if (!response.ok) throw Error("Sign-in unavailable.");
  const data = await response.json();
  if (!/^[A-Z2-9]{8}$/.test(data.user_code) || typeof data.device_code !== "string")
    throw Error("Invalid code.");
  return {
    origin,
    client,
    code: data.user_code,
    secret: data.device_code,
    expires: Date.now() + 300000,
  };
}
export async function pollLogin({
  origin,
  secret,
  client,
  expires,
}: Challenge): Promise<Login | null> {
  if (Date.now() >= expires) throw Error("That code expired. Start sign-in again.");
  const response = await request(origin, "auth/device/token", {
    client_id: client,
    device_code: secret,
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  });
  const data = await response.json();
  if (["authorization_pending", "slow_down"].includes(data.error)) return null;
  if (!response.ok || typeof data.access_token !== "string")
    throw Error("Sign-in expired or declined. Try again.");
  return { origin, token: data.access_token };
}
