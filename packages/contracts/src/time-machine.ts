import type { CardRef, SetSummary } from "./study-sets.ts";
export type ChangeField =
  | "State"
  | "Flag"
  | "Deck"
  | "Tags"
  | "Schedule"
  | "Reviews"
  | "Note type"
  | "Card"
  | "Deck name"
  | "Set name"
  | "Lapses"
  | `Field · ${string}`
  | `Membership · ${string}`;
export type ChangeOrigin = "Browser" | "Study" | "Study set" | "Undo" | "Redo" | "Editor";
export interface CardChange {
  /** Time recorded for this event. */
  time: number;
  /** Field to display or modify. */
  field: ChangeField;
  /** Value preceding the change. */
  before: string;
  /** Value following the change. */
  after: string;
  /** Source of the change or request. */
  origin: ChangeOrigin;
}
export function changeLabel(row: Pick<CardChange, "field" | "before" | "after">) {
  if (row.field.startsWith("Field · ")) return "Fields";
  if (row.field.startsWith("Membership · ") || row.field === "Set name") return "Study sets";
  if (row.field === "Deck name") return "Decks";
  if (row.field === "Card") return row.before === "∅" ? "Added" : "Deleted";
  if (row.field !== "State") return row.field;
  if (row.after === "Suspended") return "Suspended";
  if (row.before === "Suspended") return "Unsuspended";
  return row.after === "Buried" ? "Buried" : "Unburied";
}
export type TimeRange = { from: number; to: number };
export type ChangeFilter =
  | { join: "all" | "any"; items: ChangeFilter[] }
  | { query: string }
  | { not: ChangeFilter }
  | {
      field: "steps" | "before" | "after" | "property" | "kind" | "origin";
      op: string;
      value: string;
    };
export type Comparison = TimeRange & {
  condition?: ChangeFilter;
  collectionId: string;
  setId?: string;
  mode: "changes" | "events";
  category: string;
  query: string;
  page: number;
};
export const historyPageSize = 4;
export type ChangeHistory = Pick<Comparison, "from" | "to" | "collectionId" | "setId" | "page"> & {
  ref: CardRef;
  field?: ChangeField;
};
export type TimeRow = CardChange & {
  ref: CardRef;
  cardSteps: number;
  id?: number;
  title: string;
  deck: string;
  steps: number;
};
export interface TimeMachineCommands {
  /** Request time machine. */
  timeMachine: {
    input: { setId?: string };
    output: {
      sets: SetSummary[];
      setId?: string;
      collectionId: string;
      today: number;
      now: number;
      activity: { time: number; count: number }[];
      warning?: string;
    };
  };
  /** Change history. */
  changeHistory: { input: ChangeHistory; output: CardChange[] };
  /** Compare time. */
  compareTime: {
    input: Comparison;
    output: {
      rows: TimeRow[];
      ids: number[];
      total: number;
      counts: Record<string, number>;
      events: number;
      changes: number;
      pageSize: number;
    };
  };
  /** Clear time machine. */
  clearTimeMachine: { input: { collectionId: string }; output: null };
}
