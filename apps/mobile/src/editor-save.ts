import type { Draft } from "./collection";

export type Difference = { index?: number; saved: string };
export type NoteComparison = { draft: Draft; differences: Difference[] };

// The native editor returns null after a successful save. A comparison is
// a request for input, so let the mutation finish without sending a local
// commit notification. Waking the uploader here could interrupt an idle
// poll and refresh the entire library even though nothing was written.
export class NoteChanged extends Error {
  readonly comparison: NoteComparison;
  constructor(comparison: NoteComparison) {
    super("The note changed while you were editing.");
    this.comparison = comparison;
  }
}

export class DeckChanged extends Error {
  readonly saved: string;
  constructor(saved: string) {
    super("The deck name changed while you were editing.");
    this.saved = saved;
  }
}

export async function submitNote(request: Promise<string>) {
  const comparison: NoteComparison | null = JSON.parse(await request);
  if (comparison) throw new NoteChanged(comparison);
}

export async function submitDeck(request: Promise<string>) {
  const comparison: { saved: string } | string | null = JSON.parse(await request);
  if (typeof comparison === "string") return comparison;
  if (comparison) throw new DeckChanged(comparison.saved);
}

export function withSavedValue(draft: Draft, { index, saved }: Difference): Draft {
  if (index === undefined) return { ...draft, tags: saved };
  return { ...draft, fields: draft.fields.map((field, i) => (i === index ? saved : field)) };
}
