// Narrow Node entry for offline tools. Loading the full renderer here
// would pull in template execution and media dependencies during pairing.
export { snapshotAnkiDatabase } from "./export-source.ts";
export { enableSnapshotMetadataScans } from "./snapshot-collation.ts";
export { deckFold } from "./deck-collation.ts";
