import { deckLeaf, parentDeckPath } from "./deck-path.ts";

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
  /** Color treatment used to distinguish this item. */
  tone: (typeof coverTones)[number];
  /** Background scene for the deck illustration. */
  scene: (typeof coverScenes)[number];
  /** Symbol used in the deck illustration. */
  symbol: (typeof coverSymbols)[number];
  /** Text drawn on the deck cover. */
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

export const coverGroups = [
  { field: "scene", columns: 5, label: "Design", choices: coverScenes },
  { field: "tone", columns: 5, label: "Color", choices: coverTones },
  { field: "symbol", columns: 6, label: "Symbol", choices: coverSymbols },
  { field: "lettering", columns: 2, label: "Title", choices: coverTitles },
] as const;

export const coverNames: Record<DeckArt["tone"], string> = {
  teal: "Blue",
  iris: "Violet",
  berry: "Orchid",
  rose: "Rose",
  amber: "Coral",
  lagoon: "Slate",
  indigo: "Mint",
  lime: "Lime",
  gold: "Gold",
  midnight: "Midnight",
};

// Both wizards preview the result of changing one field. Keep the other
// choices intact, including a symbol the user picked before switching tabs.
export function coverOptions({ field, choices }: (typeof coverGroups)[number], art: DeckArt) {
  return choices.map((choice) => {
    const option = { ...art, [field]: choice };
    const name =
      field === "tone" ? coverNames[option.tone] : choice[0].toUpperCase() + choice.slice(1);
    return { choice, option, name, selected: art[field] === choice };
  });
}

function pick<T>(options: readonly T[]) {
  return options[Math.floor(Math.random() * options.length)];
}

export function shuffleCover(art: DeckArt): DeckArt {
  return {
    tone: pick(coverTones.filter((tone) => tone !== art.tone)),
    scene: pick(coverScenes),
    symbol: art.symbol,
    lettering: pick(coverTitles),
  };
}

export function defaultDeckArt(tone: DeckArt["tone"]): DeckArt {
  const peaks = tone === "iris" || tone === "indigo" || tone === "lagoon";
  return { tone, scene: peaks ? "peaks" : "hills", symbol: "none", lettering: "hidden" };
}

// Only the original seven participate in hashing so existing decks keep their color.
// Related decks and nested tags share the color of their top-level name.
const tones = ["iris", "lagoon", "rose", "indigo", "amber", "teal", "berry"] as const;
export function defaultTone(path: string) {
  const root = path.split("::")[0].normalize("NFC").toLowerCase();
  let hash = 0;
  for (const char of root) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return tones[hash % tones.length];
}

export function resolveDeckArt(path: string, saved?: DeckArt | null, inherited?: DeckArt) {
  return saved ?? inherited ?? defaultDeckArt(defaultTone(path));
}

// Compare explicit choices, not rendered artwork. Resetting an override must
// still save even when the inherited cover happens to look identical.
export function deckArtChanged(selected: DeckArt | null | undefined, saved?: DeckArt) {
  return coverGroups.some(({ field }) => selected?.[field] !== saved?.[field]);
}

export function coverEditorLabels(path: string) {
  return {
    title: deckLeaf(path).trim() || "New deck",
    reset: parentDeckPath(path) === undefined ? "Restore default cover" : "Use parent cover",
  };
}
