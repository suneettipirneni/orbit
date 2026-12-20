import { useButtonAction } from "@orbit/react-hooks";
import type { LayoutNote } from "./layout-note";
import { useExitGuard } from "../workspace/use-exit-guard";
import { useReducer } from "react";
import type { LayoutPreview, NoteTemplate, TemplateLayout } from "@orbit/contracts";
import { request } from "../../lib/api";
import type { SourceTab } from "./source-editor";
interface State {
  /** Templates included in this use layout draft. */
  templates: NoteTemplate[];
  /** Styles shared by the card templates. */
  css: string;
  /** Currently selected tab. */
  tab: SourceTab;
  /** Zero-based position in the containing list. */
  index: number;
  /** Zero-based position in Anki's stored order. */
  ordinal: number;
  /** Which side to display. */
  side: LayoutPreview["side"];
  /** Answer text entered by the learner. */
  typed: string;
  /** Ordering rule used to arrange the entries. */
  order: (number | null)[];
  /** Whether the operation is awaiting confirmation. */
  confirming: boolean;
  /** Whether to discard pending edits. */
  discard: boolean;
  /** Failure to report for the current operation. */
  error: string;
}
export function useLayoutDraft(
  layout: TemplateLayout,
  note: LayoutNote,
  start: number,
  close: () => void,
  saved: (templates: NoteTemplate[]) => void,
) {
  const { pending: busy, run: execute } = useButtonAction();
  const [s, patch] = useReducer((s: State, p: Partial<State>) => ({ ...s, ...p }), {
    templates: layout.templates,
    css: layout.css,
    tab: "front",
    ordinal: note.ordinal ?? 0,
    index: Math.min(start, layout.templates.length - 1),
    side: "question",
    typed: "",
    confirming: false,
    order: layout.templates.map((_, i) => i),
    discard: false,
    error: "",
  });
  const template = s.templates[s.index],
    value = s.tab === "css" ? s.css : template[s.tab];
  const structural =
    s.templates.length !== layout.templates.length ||
    s.templates.some((t, i) => s.order[i] !== i || t.name !== layout.templates[i]?.name);
  const dirty =
    structural ||
    layout.css !== s.css ||
    s.templates.some(
      (t, i) =>
        t.front !== layout.templates[i].front ||
        t.back !== layout.templates[i].back ||
        t.browser !== layout.templates[i].browser ||
        (t.targetDeckId ?? null) !== (layout.templates[i].targetDeckId ?? null),
    );
  const removed = layout.templates.flatMap((_, i) => (s.order.includes(i) ? [] : [i]));
  useExitGuard("Card templates", dirty, busy);
  const added = s.order.filter((i) => i === null).length;
  const sources = {
    modelId: note.modelId,
    revision: layout.revision,
    css: s.css,
    templates: s.templates,
    ...(structural ? { templateOrder: s.order } : {}),
  };
  function change(value: string) {
    if (s.tab === "css") patch({ css: value, error: "" });
    else
      patch({
        templates: s.templates.map((t, i) => (i === s.index ? { ...t, [s.tab]: value } : t)),
        error: "",
      });
  }
  function cancel() {
    if (!busy) {
      if (dirty) patch({ discard: true });
      else close();
    }
  }
  async function save(confirmed = false) {
    if (!dirty) return;
    const duplicate = s.templates.findIndex(
      (t, i) =>
        s.order[i] === null && s.templates.some((other, j) => i !== j && other.front === t.front),
    );
    if (duplicate >= 0) {
      patch({
        index: duplicate,
        tab: "front",
        side: "question",
        error:
          "Edit the front of " +
          s.templates[duplicate].name +
          " so it differs from the other card types.",
      });
      return;
    }
    if (!confirmed && (removed.length || (added && layout.notes))) {
      patch({ confirming: true });
      return;
    }
    return execute(async (signal) => {
      patch({ confirming: false, error: "" });
      try {
        await request(
          "saveLayout",
          {
            ...sources,
            ...(removed.length
              ? { confirmedRemovalCounts: removed.map((i) => layout.cardCounts[i]) }
              : {}),
          },
          signal,
        );
        window.dispatchEvent(new Event("orbit:refresh"));
        saved(s.templates);
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return { s: { ...s, busy }, patch, value, dirty, sources, change, cancel, save, removed, added };
}
