export const coverTones = [
  "teal",
  "iris",
  "berry",
  "rose",
  "amber",
  "lagoon",
  "indigo",
  "lime",
  "gold",
  "midnight",
] as const;
export const coverScenes = [
  "plain",
  "grid",
  "ruled",
  "dots",
  "contours",
  "pulse",
  "helix",
  "bonds",
  "circuit",
  "orbits",
  "peaks",
  "hills",
  "forest",
  "waves",
  "city",
] as const;
export const coverSymbols = [
  "none",
  "book",
  "language",
  "history",
  "art",
  "music",
  "medicine",
  "anatomy",
  "neurology",
  "orthopedics",
  "ophthalmology",
  "pharmacology",
  "hematology",
  "immunology",
  "pathology",
  "vaccination",
  "pulmonology",
  "dentistry",
  "biology",
  "genetics",
  "chemistry",
  "physics",
  "astronomy",
  "geology",
  "globe",
  "math",
  "statistics",
  "code",
  "electronics",
  "engineering",
] as const;
export const coverTitles = ["hidden", "sans", "serif", "mono"] as const;

export interface DeckArt {
  tone: (typeof coverTones)[number];
  scene: (typeof coverScenes)[number];
  symbol: (typeof coverSymbols)[number];
  lettering: (typeof coverTitles)[number];
}

export function validDeckArt(value: unknown): value is DeckArt {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 4) return false;
  const art = value as DeckArt;
  return (
    coverTones.includes(art.tone) &&
    coverScenes.includes(art.scene) &&
    coverSymbols.includes(art.symbol) &&
    coverTitles.includes(art.lettering)
  );
}
