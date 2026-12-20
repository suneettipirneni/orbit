import type { NoteTemplate } from "@orbit/contracts";

export interface TypeOrder {
  /** Templates included in this type order. */
  templates: NoteTemplate[];
  /** Ordering rule used to arrange the entries. */
  order: (number | null)[];
  /** Zero-based position in the containing list. */
  index: number;
}
export type OrderAction =
  | { type: "select"; index: number }
  | { type: "rename"; name: string }
  | { type: "deck"; id: string | null }
  | { type: "move"; step: 1 | -1 }
  | { type: "add" | "remove" };

export function editOrder(state: TypeOrder, action: OrderAction): TypeOrder {
  const { index, templates, order } = state;
  switch (action.type) {
    case "select":
      return { ...state, index: action.index };
    case "deck":
      return {
        ...state,
        templates: templates.map((t, i) => (i === index ? { ...t, targetDeckId: action.id } : t)),
      };
    case "rename":
      return {
        ...state,
        templates: templates.map((t, i) => (i === index ? { ...t, name: action.name } : t)),
      };
    case "add": {
      let n = templates.length + 1;
      while (templates.some((t) => t.name.trim().toLowerCase() === "card " + n)) n++;
      return {
        templates: [...templates, { ...templates[index], name: "Card " + n }],
        order: [...order, null],
        index: templates.length,
      };
    }
    case "remove": {
      if (templates.length === 1) return state;
      return {
        templates: templates.filter((_, i) => i !== index),
        order: order.filter((_, i) => i !== index),
        index: Math.min(index, templates.length - 2),
      };
    }
    case "move": {
      const next = index + action.step;
      if (next < 0 || next >= templates.length) return state;
      return {
        templates: swap(templates, index, next),
        order: swap(order, index, next),
        index: next,
      };
    }
  }
}
function swap<T>(items: T[], a: number, b: number) {
  const copy = items.slice();
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
}
export function nameError(templates: NoteTemplate[]) {
  const names = templates.map((t) => t.name.trim());
  if (names.some((n) => !n || /["\n\r]/.test(n)))
    return "Enter a name for every card type. Quotes and line breaks are reserved.";
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length)
    return "Each card type needs a unique name.";
  return "";
}
