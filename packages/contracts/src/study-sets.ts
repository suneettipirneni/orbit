// Portable identity is per card. A note can have several independently studied clozes.
export interface CardRef {
  /** Portable note identifier preserved across collections. */
  note_guid: string;
  /** Card ordinal within the note. */
  card_ord: number;
}
export interface PatchCard extends CardRef {
  /** Whether the scheduler should exclude this card until resumed. */
  suspended: boolean;
}
export const patchLimit = 50_000;
export const patchBytes = 10 * 1024 * 1024;
export const patchExtension = /\.(?:anki|anti)patch$/i;
export const cardKey = (card: CardRef) => JSON.stringify([card.note_guid, card.card_ord]);
export function reference({ note_guid, card_ord }: CardRef): CardRef {
  return { note_guid, card_ord };
}
export function normalizePatch(rows: unknown): PatchCard[] {
  if (!Array.isArray(rows) || !rows.length || rows.length > patchLimit)
    throw Error("Choose a patch with 1–50,000 cards.");
  const cards = new Map<string, PatchCard>();
  for (const row of rows) {
    if (
      !row ||
      typeof row.note_guid !== "string" ||
      !row.note_guid.trim() ||
      !Number.isSafeInteger(row.card_ord) ||
      row.card_ord < 0 ||
      typeof row.suspended !== "boolean"
    )
      throw Error("Invalid card in study patch.");
    const card = {
      note_guid: row.note_guid.trim(),
      card_ord: row.card_ord,
      suspended: row.suspended,
    };
    const key = cardKey(card),
      previous = cards.get(key);
    if (previous && previous.suspended !== row.suspended)
      throw Error("Conflicting suspension states in patch.");
    cards.set(key, card);
  }
  return [...cards.values()];
}
const format = "anki-share-tools/ankipatch";
export function parsePatch(text: string) {
  if (new TextEncoder().encode(text).length > patchBytes)
    throw Error("Study patches must be at most 10 MB.");
  const data = JSON.parse(text);
  if (
    data?.format !== format ||
    data.version !== 1 ||
    (data.created_at != null && typeof data.created_at !== "string")
  )
    throw Error("Choose a Share Tools v1 .ankipatch file.");
  return normalizePatch(data.cards);
}
export function writePatch(rows: PatchCard[], exact = false) {
  const cards = normalizePatch(
    rows.map((row) => ({ ...reference(row), suspended: exact && row.suspended })),
  );
  const data =
    JSON.stringify({ format, version: 1, created_at: new Date().toISOString(), cards }) + "\n";
  if (new TextEncoder().encode(data).length > patchBytes)
    throw Error("Select fewer cards to fit the 10 MB file limit.");
  return data;
}
export type SetSummary = { id: string; name: string; count: number };
export type SetChange = { collectionId: string } & (
  | { action: "create"; name: string; ids: number[] }
  | { action: "add" | "remove"; id: string; ids: number[] }
  | { action: "rename"; id: string; name: string }
  | { action: "delete"; id: string }
  | { action: "restore"; id: string; deletedAt: number }
  | { action: "clear" }
);
export type SetScope = { id: string; from?: number; to?: number };
export type PatchStatus = "suspend" | "unsuspend" | "same" | "missing" | "ambiguous";
export type PatchPreviewRow = {
  id?: number;
  title: string;
  deck: string;
  ordinal: number;
  status: PatchStatus;
};
export type PatchPreview = { token: string; name: string; rows: PatchPreviewRow[] };
export type PatchDecision = { token: string } & (
  | { action: "cancel" }
  | { action: "save"; name: string }
  | { action: "apply"; ids: number[]; keepAs?: string }
);
export interface StudySetCommands {
  /** Request study sets. */
  studySets: {
    input: Record<string, never>;
    output: {
      profile: string;
      collectionId: string;
      sets: SetSummary[];
      deleted?: (SetSummary & { deletedAt: number })[];
      today: number;
    };
  };
  /** Request study set cards. */
  studySetCards: {
    input: SetScope & { collectionId: string };
    output: {
      ids: number[];
      suspended: number;
      missing: number;
      batches: { time: number; count: number }[];
    };
  };
  /** Edit study set. */
  editStudySet: { input: SetChange; output: string | null };
  /** Request queue study patch. */
  queueStudyPatch: { input: { collectionId: string; name: string; text: string }; output: null };
  /** Request study patch preview. */
  studyPatchPreview: { input: Record<string, never>; output: PatchPreview | null };
  /** Request decide study patch. */
  decideStudyPatch: { input: PatchDecision; output: number };
  /** Create study patch. */
  createStudyPatch: {
    input: { collectionId: string; ids: number[]; exact: boolean };
    output: { text: string; count: number };
  };
}
