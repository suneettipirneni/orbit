import type { BrowserCard, CardGridRow, CardSortColumn } from "@orbit/contracts";
export type ColumnKey = CardSortColumn | "question" | "answer" | "state";
export const columnGroups = ["Card and note", "Scheduling", "History", "FSRS"] as const;
interface Column {
  /** Group containing the current item. */
  group: (typeof columnGroups)[number];
  /** Stable key used to match this entry across updates. */
  key: ColumnKey;
  /** Human-readable text identifying this control. */
  label: string;
  /** Horizontal extent available for layout. */
  width: number;
  /** Restrict input to numeric values. */
  numeric?: boolean;
}
export const columns: Column[] = [
  { key: "question", group: "Card and note", label: "Question", width: 286 },
  { key: "noteType", group: "Card and note", label: "Note type", width: 104 },
  { key: "due", group: "Scheduling", label: "Due", width: 80 },
  { key: "state", group: "Scheduling", label: "State", width: 88 },
  { key: "deck", group: "Card and note", label: "Deck", width: 126 },
  { key: "template", group: "Card and note", label: "Card type", width: 108 },
  { key: "intervalDays", group: "Scheduling", label: "Interval", width: 80, numeric: true },
  { key: "reviews", group: "History", label: "Reviews", width: 84, numeric: true },
  { key: "tags", group: "Card and note", label: "Tags", width: 114 },
  { key: "lapses", group: "History", label: "Lapses", width: 78, numeric: true },
  { key: "answer", group: "Card and note", label: "Answer", width: 230 },
  { key: "noteFld", group: "Card and note", label: "Sort field", width: 180 },
  { key: "noteCrt", group: "History", label: "Created", width: 148 },
  { key: "noteMod", group: "History", label: "Note modified", width: 148 },
  { key: "cardMod", group: "History", label: "Card modified", width: 148 },
  { key: "cardEase", group: "Scheduling", label: "Ease", width: 74, numeric: true },
  {
    key: "originalPosition",
    group: "Scheduling",
    label: "Original position",
    width: 118,
    numeric: true,
  },
  { key: "difficulty", group: "FSRS", label: "Difficulty", width: 86, numeric: true },
  { key: "stability", group: "FSRS", label: "Stability", width: 82, numeric: true },
  { key: "retrievability", group: "FSRS", label: "Retrievability", width: 106, numeric: true },
];
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
export const date = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
export const percent = new Intl.NumberFormat(undefined, { style: "percent" });
const duration = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function durationLabel(days: number) {
  if (days < 1 / 24) return duration.format(days * 1440) + " min";
  return days < 1 ? duration.format(days * 24) + " h" : duration.format(days) + " d";
}

export function dueLabel(card: BrowserCard) {
  if (card.state === "Suspended" || card.state === "Buried") return card.state;
  if (card.dueDate !== null) return date.format(card.dueDate * 1000);
  return card.duePosition === null ? card.state : "New #" + card.duePosition;
}
export function valueOf(card: CardGridRow, key: ColumnKey): string {
  if (key === "answer") return card.answer ?? "";
  if (key === "due") return dueLabel(card);
  if (key === "noteCrt") return timestamp.format(card.noteId);
  if (key === "noteMod" || key === "cardMod") return timestamp.format(card[key] * 1000);
  if (key === "cardEase") return card.cardEase === null ? "New" : percent.format(card.cardEase);
  if (key === "retrievability")
    return card.retrievability === null ? "—" : percent.format(card.retrievability);
  if (key === "difficulty")
    return card.difficulty === null ? "—" : percent.format((card.difficulty - 1) / 9);
  if (key === "stability") return card.stability === null ? "—" : durationLabel(card.stability);
  if (key === "originalPosition") return card.originalPosition?.toString() ?? "—";
  if (key === "tags") return card.tags.join(", ");
  if (key === "intervalDays") return card.intervalDays > 0 ? card.intervalDays + " d" : "—";
  return String(card[key]);
}

export function gridValue(card: CardGridRow, key: ColumnKey) {
  if (
    key === "due" &&
    card.dueDate !== null &&
    card.state !== "Suspended" &&
    card.state !== "Buried"
  )
    return shortDate.format(card.dueDate * 1000);
  return valueOf(card, key);
}
