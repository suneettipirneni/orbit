import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Open real native writes and reseal historical or invalid variants with
// a fresh operation ID. The whole header is authenticated on each write.
export function openFixture(key: string, packet: { id: string; body: string }, header: string) {
  return openBytes(key, packet, header).toString();
}

export function openBytes(key: string, packet: { id: string; body: string }, header: string) {
  const secret = Buffer.from(key, "hex");
  const aad = Buffer.from("Orbit/changes/v1/anki18" + header);
  const sealed = Buffer.from(packet.body.slice(header.length), "hex");
  const decoder = createDecipheriv("aes-256-gcm", secret, Buffer.from(packet.id, "hex"));
  decoder.setAAD(aad);
  decoder.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([decoder.update(sealed.subarray(0, -16)), decoder.final()]);
}

export function sealFixture(key: string, header: string, text: string | Buffer) {
  const secret = Buffer.from(key, "hex");
  const aad = Buffer.from("Orbit/changes/v1/anki18" + header);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, nonce);
  cipher.setAAD(aad);
  const body =
    header +
    cipher.update(Buffer.from(text)).toString("hex") +
    cipher.final("hex") +
    cipher.getAuthTag().toString("hex");
  return { id: nonce.toString("hex"), body, verdict: "accepted" as const };
}
