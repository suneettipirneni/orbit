import { defaultTone, type DeckArt } from "@orbit/contracts";
import vectors from "../assets/cover-vectors.json" with { type: "json" };
export const { palette, icons, scenes } = vectors;

export { defaultTone };

export function coverColors(name: string, art?: DeckArt) {
  const { cover, horizon } = palette[art?.tone ?? defaultTone(name)];
  return [cover, horizon] as const;
}
