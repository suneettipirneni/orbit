// Keep the original immutable draft in the editor. When a peer changed the
// note, the local owner returns its current contents without writing. Every
// retry must compare that exact revision again inside the owner's transaction.
export interface Draft {
  /** Identifier for this editor. */
  id?: string;
  /** Version used to detect changes to the editor. */
  revision?: { identity: string; contents: string };
  /** Identifier of the deck in the collection. */
  deckID: string;
  /** Labels included in this editor. */
  labels: string[];
  /** Note fields in schema order. */
  fields: string[];
  /** Tags attached to the notes. */
  tags: string;
}
export type Difference = { index?: number; saved: string };
export type NoteComparison = { draft: Draft; differences: Difference[] };

export class NoteChanged extends Error {
  readonly comparison: NoteComparison;
  constructor(comparison: NoteComparison) {
    super("The note changed while you were editing.");
    this.comparison = comparison;
  }
}

export function withSavedValue(draft: Draft, { index, saved }: Difference): Draft {
  if (index === undefined) return { ...draft, tags: saved };
  return { ...draft, fields: draft.fields.map((field, i) => (i === index ? saved : field)) };
}

export function mergeNote(base: Draft, mine: Draft, current: Draft): NoteComparison {
  if (
    !base.revision ||
    !base.id ||
    [mine, current].some(
      (note) =>
        note.id !== base.id ||
        note.revision?.identity !== base.revision?.identity ||
        note.fields.length !== base.fields.length ||
        note.labels.length !== base.labels.length ||
        note.labels.some((label, i) => label !== base.labels[i]),
    )
  )
    throw Error("The note or its fields changed. Copy your edits before reopening the note.");

  const differences: Difference[] = [];
  function merge(original: string, typed: string, saved: string, index?: number) {
    if (typed === original) return saved;
    if (original !== saved && typed !== saved)
      differences.push(index === undefined ? { saved } : { index, saved });
    return typed;
  }
  const fields = mine.fields.map((text, i) => merge(base.fields[i], text, current.fields[i], i));
  // A union would silently undo a deliberate tag removal.
  const tags = merge(base.tags, mine.tags, current.tags);
  return { draft: { ...current, fields, tags }, differences };
}

export async function submitNote(
  base: Draft,
  draft: Draft,
  save: (draft: Draft) => Promise<string>,
  rebase: (current: Draft, pending: Draft) => void,
) {
  for (;;) {
    const current: Draft | null = JSON.parse(await save(draft));
    if (current === null) return;
    const comparison = mergeNote(base, draft, current);
    // Retain the exact draft sent on a retry, even if its receipt is lost.
    rebase(current, comparison.draft);
    if (comparison.differences.length) throw new NoteChanged(comparison);
    if (draft.revision?.contents === current.revision?.contents)
      throw Error("The note could not be saved. Reopen the editor.");
    base = current;
    draft = comparison.draft;
  }
}

export async function addSampleDeck(db: {
  submitDeck(name: string, id: null, expected: null, ticket: null): Promise<string>;
  submitNote(draft: string, ticket: null): Promise<string>;
}) {
  const deckID: string = JSON.parse(await db.submitDeck("Astronomy", null, null, null));
  const pairs = [
    ["Which planet has the shortest day?", "Jupiter. It turns once in about 10 hours."],
    ["What causes the seasons on Earth?", "The tilt of Earth’s axis as it orbits the Sun."],
    ["What is a light-year?", "The distance light travels in a year."],
    ["Which planet is closest to the Sun?", "Mercury."],
    ["Which galaxy contains our solar system?", "The Milky Way."],
    ["What keeps the Moon in orbit around Earth?", "Gravity."],
  ];
  for (const fields of pairs) {
    const draft: Draft = { deckID, labels: ["Front", "Back"], fields, tags: "astronomy" };
    await db.submitNote(JSON.stringify(draft), null);
  }
}
