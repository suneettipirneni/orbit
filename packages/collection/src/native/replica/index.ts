// The pairing host owns credentials, staging and publication.
// The collection owns schema checks, portable content and review identity.
// No database connection or SQL statement crosses this boundary.
//
//   local profile -> snapshotSource -> prepareComparison -> compareSnapshots
//                 -> stageDatabase -> encrypted transfer -> verifyReplicaSeed
export { snapshotSource, stageDatabase } from "./seed.ts";
export { createSeedWriter } from "@orbit/anki.js";
export { buildConfirmedCopy } from "./confirmed.ts";
export { verifyReplicaSeed } from "./join.ts";
export { Identities } from "./identity.ts";
export { prepareComparison, prepareComparisonPackage, compareSnapshots } from "./compare.ts";
export {
  checkRecoveryProfile,
  copyRecoveryMedia,
  withClosedReplica,
  confirmedMedia,
  type RotationSource,
} from "@orbit/anki.js/maintenance";
export { recoverOutbox } from "./recover.ts";
export { stageLocalFork } from "./local-fork.ts";
export { migrationInventory } from "./migration.ts";
export { pendingAnkiMedia } from "./migration-media.ts";
