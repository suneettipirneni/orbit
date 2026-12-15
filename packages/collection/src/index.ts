import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../../", import.meta.url));
export { startWorkspaceEngine } from "./native/engine.ts";

export type { ProfileSource, WorkspaceCall } from "./native/engine.ts";
export type { CollectionProcess } from "./native/process-channel.ts";
export { openRegularFile, openArchivedAttachment } from "./native/attachment-files.ts";
