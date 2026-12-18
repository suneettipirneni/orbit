export class DeckChanged extends Error {
  readonly saved: string;
  constructor(saved: string) {
    super("The deck name changed while you were editing.");
    this.saved = saved;
  }
}

export async function submitDeck(request: Promise<string>) {
  const comparison: { saved: string } | string | null = JSON.parse(await request);
  if (typeof comparison === "string") return comparison;
  if (comparison) throw new DeckChanged(comparison.saved);
}
