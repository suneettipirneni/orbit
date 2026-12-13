import type { NoteGridRow, NoteColumnKey } from "@orbit/contracts";
import { columns, date, percent } from "./columns";

const labels = {
  noteFld: "Sort field",
  noteType: "Note type",
  template: "Cards",
  tags: "Tags",
  noteCrt: "Created",
  noteMod: "Note modified",
  cardMod: "Card modified",
  reviews: "Reviews",
  lapses: "Lapses",
  question: "Question",
  answer: "Answer",
  deck: "Deck",
  due: "Due",
  cardEase: "Avg. ease",
  intervalDays: "Avg. interval",
  originalPosition: "Original position",
  stability: "Stability",
  difficulty: "Difficulty",
  retrievability: "Retrievability",
} satisfies Record<NoteColumnKey, string>;

const noteWidths: Partial<Record<NoteColumnKey, number>> = {
  noteType: 200,
  template: 76,
  intervalDays: 102,
  cardEase: 88,
  due: 112,
};

export const noteColumns = (Object.keys(labels) as NoteColumnKey[]).map((key) => {
  const column = columns.find((column) => column.key === key)!;
  return {
    ...column,
    key,
    label: labels[key],
    numeric: column.numeric || key === "template",
    width: noteWidths[key] ?? column.width,
  };
});

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

// Anki rounds days and seconds to whole units and uses one decimal for other units.
const amount = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function noteSpan(days: number) {
  if (days < 1 / 1440) return Math.round(days * 86400) + " s";
  if (days < 1 / 24) return amount.format(days * 1440) + " min";
  if (days < 1) return amount.format(days * 24) + " h";
  if (days < 365 / 12) return Math.round(days) + " d";
  if (days < 365) return amount.format((days * 12) / 365) + " mo";
  return amount.format(days / 365) + " yr";
}

export function noteValue(note: NoteGridRow, column: NoteColumnKey) {
  switch (column) {
    case "noteFld":
      return note.title;
    case "question":
    case "answer":
      return note[column] ?? "";
    case "due":
      return note.due === null ? "—" : date.format(note.due * 1000);
    case "cardEase":
      return note.cardEase === null ? "New" : percent.format(note.cardEase);
    case "originalPosition":
      return note.originalPosition?.toString() ?? "—";
    case "stability":
    case "intervalDays":
      return note[column] === null ? "—" : noteSpan(note[column]);
    case "retrievability":
      return note.retrievability == null ? "—" : percent.format(note.retrievability);
    case "difficulty":
      return note.difficulty === null ? "—" : percent.format((note.difficulty - 1) / 9);
    case "tags":
      return note.tags.join(", ");
    case "template":
      return String(note.cardCount);
    case "noteCrt":
      return timestamp.format(note.id);
    case "noteMod":
      return timestamp.format(note.noteMod * 1000);
    case "cardMod":
      return note.cardMod === null ? "—" : timestamp.format(note.cardMod * 1000);
    default:
      return String(note[column]);
  }
}
