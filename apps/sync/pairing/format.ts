// The desktop publisher and the iOS reader must agree on the exact byte
// layout. The file digest identifies the assembled plaintext on a device.
// An object ID identifies one encrypted piece on the server. Swapping
// these would make retries request the wrong object and could expose which
// files different collections share.

import { createHash } from "node:crypto";

// The original seed starts at zero. A derived seed carries its exact log receipt.
// IDs hash the sealed bytes, so the relay cannot match a known plaintext file.
export const chunkSize = 1024 * 1024;
export const objectLimit = 8 * chunkSize;
export const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const objectId = /^[0-9a-f]{64}$/;

export interface Invite {
  version: 1 | 2;
  url: string;
  token: string;
  manifest: string;
  secret: string;
  // Only derived invitations name a parent. The operator keeps the
  // original digest even when selecting a newer database for the join.
  base?: string;
}
export interface SeedFile {
  background?: boolean;
  name: string;
  size: number;
  sha256: string;
  chunks: string[];
}
export interface Manifest {
  version: 1;
  key: string;
  predecessor?: string;
  confirmed?: { base: string; cursor: number; checkpoint: string };
  database: SeedFile;
  media: SeedFile[];
}

export function endpoint(url: string) {
  const parsed = new URL(url);
  if (
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    parsed.search ||
    !/^(?:\/c\/[0-9a-f]{64})?\/v1\/changes$/.test(parsed.pathname) ||
    !(
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" && parsed.hostname === "127.0.0.1")
    )
  )
    throw Error("Use an HTTPS relay URL ending in /v1/changes, or HTTP on 127.0.0.1.");
  return parsed;
}

// Every media name denotes a single regular file under collection.media.
// Reject ambiguous separators on all hosts, including those where they are legal.
export function checkName(name: string) {
  if (typeof name !== "string" || !name || name === "." || name === ".." || /[\\/\0:]/.test(name))
    throw Error("Unsupported media filename.");
}
