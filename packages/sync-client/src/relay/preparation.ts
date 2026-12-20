import type { ReceivedPacket } from "./types.ts";
import { InvalidSyncPacket } from "./delta.ts";

export interface ReplayReceipt {
  /** Records or dependencies affected by this operation. */
  changed: string[];
  /** Whether the current queue remains valid after replay. */
  queueUnchanged?: boolean;
  /** Whether the displayed review turn is no longer valid. */
  turnInvalidated?: boolean;
}

// A page can span several presentations. A later unrelated write must
// never suppress an earlier invalidation, even if replay stops partway.
export class ReplayChanges {
  changed = false;
  activeChanged = false;
  observe(receipt: ReplayReceipt) {
    if (!receipt.changed.length) return;
    this.changed = true;
    if (receipt.turnInvalidated || !receipt.queueUnchanged) this.activeChanged = true;
  }
}

type Slice = ReplayReceipt & { preparing?: boolean; waiting?: boolean };
type Request =
  | {
      action: "beginApply";
      cursor: number;
      packet: { id: string; body: string };
      verdict: ReceivedPacket["verdict"];
    }
  | { action: "continueApply"; cursor: number; id: string };

// A large remote import can take many turns. Only its first request carries
// ciphertext. Yield the owner after each slice so a local grade can run.
// Back off when the engine is waiting for its background decoder.
export async function preparePacket<T extends Slice>(
  run: (request: Request) => Promise<T>,
  cursor: number,
  { id, body, verdict }: ReceivedPacket,
): Promise<T> {
  let request: Request = { action: "beginApply", cursor, packet: { id, body }, verdict };
  for (;;) {
    const result = await run(request);
    if ("invalidPacket" in result) throw new InvalidSyncPacket();
    if (!result.preparing) return result;
    if (result.waiting) await new Promise((resolve) => setTimeout(resolve, 2));
    request = { action: "continueApply", cursor, id };
  }
}
