import type { Deck } from "@orbit/study-sync/home";
import { defaultDeckArt, defaultTone, resolveDeckArt, type DeckArt } from "@orbit/contracts";
import vectors from "../assets/cover-vectors.json" with { type: "json" };
export const { palette, icons, scenes } = vectors;

export function artFor(deck: Deck) {
  return resolveDeckArt(deck.name, deck.art, deck.inheritedArt);
}

export function coverColors(name: string, art?: DeckArt) {
  const { cover, horizon } = palette[art?.tone ?? defaultTone(name)];
  return [cover, horizon] as const;
}

// Labels are hidden at row sizes. Symbols, editor samples and non-default
// landscapes still need their own drawing, even on a small surface.
export function compactCoverTone(art: DeckArt, width: number, sample: boolean) {
  if (sample || width > 36 || art.symbol !== "none") return;
  if (art.scene === defaultDeckArt(art.tone).scene) return art.tone;
}
