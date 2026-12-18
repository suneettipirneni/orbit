// A QR is private data, never a deep link. Scan locally and check the
// relay before either native installer makes its first network request.
export type Invitation = {
  version: 2;
  url: string;
  secret: string;
  manifest: string;
  token: string;
};
const prefix = "orbit-pair:v2:";
export function scanInvitation(code: string): Invitation {
  const invalid = Error("Scan a pairing code shown by Orbit on your other device.");
  if (!code.startsWith(prefix) || code.length > 1500) throw invalid;
  try {
    const { version, url, token, secret, manifest } = JSON.parse(code.slice(prefix.length));
    const relay = new URL(url);
    if (
      version !== 2 ||
      relay.href !== url ||
      relay.username ||
      relay.password ||
      relay.search ||
      relay.hash ||
      !(
        relay.protocol === "https:" ||
        (relay.protocol === "http:" && relay.hostname === "127.0.0.1")
      ) ||
      !/^\/(c\/[a-f0-9]{64}\/)?v1\/changes$/.test(relay.pathname) ||
      ![token, manifest].every((x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x)) ||
      typeof secret !== "string" ||
      !/^[a-zA-Z0-9+/]{43}=$/.test(secret)
    )
      throw invalid;
    return { version, url, token, secret, manifest };
  } catch {
    throw invalid;
  }
}
export function pairingCode(invite: Invitation) {
  const { version, url, token, secret, manifest } = invite;
  const code = prefix + JSON.stringify({ version, url, token, secret, manifest });
  scanInvitation(code);
  return code;
}

// Four blank modules around the edge let a camera locate the corners.
// Render a single SVG path on both platforms without a network service.
export function drawCode(qr: {
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}) {
  const n = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (qr.isDark(y, x)) path += "M" + (x + 4) + " " + (y + 4) + "h1v1h-1z";
  return { path, viewBox: "0 0 " + (n + 8) + " " + (n + 8) };
}
