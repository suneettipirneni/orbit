import type { DeckArt } from "@orbit/contracts";
import type { SFSymbol } from "expo-symbols";

// Match the pigments in packages/ui/src/deck-cover.css. Only the original
// seven participate in hashing so existing uncustomized decks keep their color.
const automatic = ["iris", "lagoon", "rose", "indigo", "amber", "teal", "berry"] as const;
const pigments = {
  iris: ["#8147fe", "#ffafcf"],
  lagoon: ["#6784ab", "#b6e2ec"],
  rose: ["#fc486d", "#ffd397"],
  indigo: ["#00a798", "#a8ffbf"],
  amber: ["#ff6728", "#ffe397"],
  teal: ["#176dff", "#70edff"],
  berry: ["#c036b8", "#ffac91"],
  gold: ["#e59515", "#fff39b"],
  lime: ["#57a127", "#e3fa86"],
  midnight: ["#2e326e", "#b09bff"],
} satisfies Record<DeckArt["tone"], [string, string]>;

export function coverColors(name: string, art?: DeckArt) {
  if (art && Object.hasOwn(pigments, art.tone)) return pigments[art.tone];
  return pigments[defaultTone(name)];
}

export function defaultTone(name: string) {
  let hash = 0;
  for (const char of name.split("::")[0].normalize("NFC").toLowerCase())
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return automatic[hash % automatic.length];
}

export const symbols = {
  none: undefined,
  book: "book",
  language: "character.book.closed",
  history: "building.columns",
  art: "paintpalette",
  music: "music.note",
  medicine: "stethoscope",
  anatomy: "figure.stand",
  neurology: "brain",
  orthopedics: "figure.walk",
  ophthalmology: "eye",
  pharmacology: "pills",
  hematology: "drop",
  immunology: "shield",
  pathology: "microbe",
  vaccination: "syringe",
  pulmonology: "lungs",
  dentistry: "mouth",
  biology: "leaf",
  genetics: "fossil.shell",
  chemistry: "flask",
  physics: "atom",
  astronomy: "moon.stars",
  geology: "mountain.2",
  globe: "globe",
  math: "sum",
  statistics: "chart.bar",
  code: "chevron.left.forwardslash.chevron.right",
  electronics: "cpu",
  engineering: "gearshape",
} satisfies Record<DeckArt["symbol"], SFSymbol | undefined>;
