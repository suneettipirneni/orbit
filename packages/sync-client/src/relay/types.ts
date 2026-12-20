// The relay receives sealed packets and supplies an ordered decision.
// The host owns local transactions. These interfaces are the handoff
// between the two, whether the host call is synchronous SQLite or a
// promise across a process boundary.
//
//   pending() -> immutable bytes -> exchange -> apply() -> status()
//       ^                                         |
//       +---------- retry from committed cursor --+
//
// Returning from apply must mean that the data changes and cursor are
// durable together. An HTTP receipt alone cannot satisfy this contract.

import type { SyncCounts, SyncPage } from "../session/types.ts";

/**
 * The owner encrypts a change once, assigns it an ID and saves the
 * pair before sending. Retries must reuse both values. Re-encrypting
 * can produce different bytes for the same edit, which the server
 * would correctly reject as a collision.
 */
export interface Packet {
  /** Identifier for this packet. */
  id: string;
  /** Main content of the view. */
  body: string;
}

/**
 * A verdict describes what happened to a proposed change. Accepted
 * means the required versions matched. Rebased means the server allowed
 * a safe operation, such as adding a tag, on top of newer data. Conflict
 * keeps the alternative for comparison. Staged acknowledges one piece
 * of a larger change. Legacy predates recorded decisions. Media packets
 * have no collection verdict.
 */
export interface ReceivedPacket extends Packet {
  /** Outcome of applying the incoming packet. */
  verdict?: "accepted" | "rebased" | "conflict" | "staged" | "legacy";
}

/** A bounded group of local changes paired with the saved position to pull from. */
export interface OutboxPage {
  /** Position in the ordered change stream. */
  cursor: number;
  /**
   * A fingerprint of the IDs saved so far. For example, two collections
   * can both have 40 rows but different edits at row 35. The relay checks
   * the fingerprint before accepting row 41. Native stores update it in
   * the same transaction as cursor. Only legacy stores without receipts
   * omit this field. See the SHA-256 format in apps/sync/README.md.
   */
  checkpoint?: string;
  /**
   * A preview can show an image from position 900 even while downloading
   * row 301. Verify that future history again on restart. Keep the actual
   * saved cursor at 300 until all the intervening pieces have arrived.
   */
  receipt?: { cursor: number; checkpoint: string };
  /** Outgoing packets awaiting delivery. */
  packets: Packet[];
  /** Optional fixed-width opaque media labels. Never include raw filenames. */
  index?: string;
  /** Opaque labels for missing files used by the current or upcoming cards. */
  want?: string;
  /** A partial disk scan has more local files to inspect even if the network is idle. */
  scanning?: boolean;
  /** Next encrypted initial attachment chunk, selected by the private journal. */
  seed?: string;
}

type AsyncValue<T> = T | Promise<T>;
export interface RelayStore {
  /** Read the durable cursor and a bounded prefix of the sealed outbox in commit order. */
  pending(limit?: number): AsyncValue<OutboxPage>;
  /** Read the ordered suffix after a stored packet. A missing anchor or
   * incomplete fragment returns the current cursor and no packets. */
  pendingAfter?(id: string, limit: number): AsyncValue<OutboxPage>;
  /**
   * Save the change and its position together. Returning { changed: [] }
   * means "saved, nothing on screen needs refreshing". For a collection or attachment
   * change that fails verification, roll it back and throw InvalidSyncPacket
   * instead. Ordinary database errors should keep their original type.
   */
  apply(cursor: number, packet: ReceivedPacket): AsyncValue<{ changed: string[] }>;
  /** Authenticate a complete review asset without advancing the log. */
  preview?(
    head: number,
    entries: (Packet & { cursor: number })[],
    headCheckpoint?: string,
  ): AsyncValue<{ changed: string[] }>;
  /** Verify and checkpoint initial bytes outside the ordered incremental log. */
  seedChunk?(id: string, bytes: Uint8Array): AsyncValue<{ changed: string[] }>;
  /** Records a failed initial sync. */
  seedFailed?(id: string): AsyncValue<void>;
  /**
   * Save up to 16 small entries in order. Stop before the first failure.
   * For [41, 42, 43] with unreadable 42, report applied=1 and the keys
   * changed by 41. On [42, 43] report applied=0 so apply can check 42
   * alone. Throwing after committing 41 would hide that update from React.
   */
  applyGroup?(
    entries: (ReceivedPacket & { cursor: number })[],
  ): AsyncValue<{ applied: number; changed: string[] }>;
  /** Reads the latest sync counts from storage. */
  status(): AsyncValue<SyncCounts>;
}

export interface PacketCodec {
  /** Converts the value to its wire representation. */
  encode(hex: string): string;
  /** Parses the wire representation. */
  decode(base64: string): string | undefined;
}

// Only the two request shapes used by the relay cross a host boundary.
// Native hosts can authenticate these without exporting the device token.
export type RelayFetch = (
  url: string,
  init: {
    signal: AbortSignal;
    headers: Record<string, string>;
    redirect: "error";
    credentials: "omit";
    cache: "no-store";
    method?: "POST";
    body?: string;
  },
) => Promise<Response>;

export type RelayConnection = { url: string; codec?: PacketCodec; fetch?: typeof fetch } & (
  | { token: string; authenticatedFetch?: never }
  | { authenticatedFetch: RelayFetch; token?: never }
);

export type RelayOptions = RelayConnection & {
  channel?: "collection" | "media";
  store: RelayStore;
  /** Overlap one read-only delta page with local replay. Defaults to true. */
  readAhead?: boolean;
  /** Allow one durable batch to upload during replay. Requires immutable pendingAfter rows. */
  uploadAhead?: boolean;
};

export type LogEntry = ReceivedPacket & { cursor: number };
export interface ExchangeResult {
  /** Used by read-ahead and preview receipts. Compute the saved cursor’s digest locally. */
  checkpoints?: { end: string; head: string };
  /** Zero-based page to read or display. */
  page: OutboxPage;
  /** Latest log position reported by the relay. */
  head: number;
  /** Log entries returned by the relay. */
  changes: LogEntry[];
  /** Preview of the proposed result. */
  preview?: LogEntry[];
  /** Render in the surrounding flow. */
  inline?: Response;
}

/**
 * Use step for normal sync. exchange only transfers and validates a page.
 * A caller using exchange directly must arrange ordered application in
 * the local store before claiming that anything has been saved.
 */
export interface RelayAdapter {
  /** Reads sync counts without contacting the relay. */
  local(): Promise<SyncCounts>;
  /** Performs one page of relay synchronization. */
  step(wait: boolean, signal: AbortSignal): Promise<SyncPage>;
  /** Sends pending operations and reads the relay response. */
  exchange(signal: AbortSignal, wait?: boolean): Promise<ExchangeResult>;
}
