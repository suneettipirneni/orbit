import type { EditableNote } from "@orbit/contracts";
export type LayoutNote = Pick<EditableNote, "modelId" | "ordinal" | "id" | "deck" | "noteType">;
