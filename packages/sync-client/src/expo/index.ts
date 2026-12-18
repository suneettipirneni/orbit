import type { PacketCodec } from "../relay/types.ts";
// Keep Expo optional. The app supplies its local module and the core client
// remains importable in a browser, a Node process or a standalone JS test.
import { createProfileAdapter } from "../profile/adapter.ts";
import { createExpoCollection, type ExpoCollection } from "./collection.ts";
import { createExpoMedia, type ExpoMedia } from "./media.ts";

export { createExpoCollection, createExpoMedia, type ExpoCollection, type ExpoMedia };
export type ExpoSyncModule = ExpoCollection & ExpoMedia;

export function createExpoAdapter(db: ExpoSyncModule, codec?: PacketCodec) {
  return createProfileAdapter({
    collection: createExpoCollection(db, codec),
    media: createExpoMedia(db, codec),
  });
}

export { installExpoSnapshot, type ExpoSnapshot } from "./snapshot.ts";
export { createExpoProfile, type ExpoProfile } from "./profile.ts";
export { publishExpoSnapshot, type ExpoEnrollment, type EnrollmentPlan } from "./enrollment.ts";

export { selectBinaryCodec } from "../relay/binary-codec.ts";
export { readExpoInvitation } from "./invitation.ts";
