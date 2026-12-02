import type { CoreCollection } from "@orbit/anki-core";
import { renderFace } from "@orbit/anki-renderer/node";
import type { Commands, LayoutChange, NoteTemplate } from "@orbit/contracts";
import { regularDeckNames } from "../decks/branches.ts";
import { noteTags } from "../../editor-source.ts";
import { tagCaseFold } from "../../tag-case-fold.ts";
import {
  modelFor,
  requireRevision,
  newPartId,
  updateModel,
  type Model,
  type Note,
} from "./model.ts";

function browserConfig(browser: NonNullable<NoteTemplate["browser"]>) {
  return {
    qFormatBrowser: browser.front,
    aFormatBrowser: browser.back,
    browserFontName: browser.font,
    browserFontSize: browser.size,
  };
}

function matching(source: NoteTemplate[], model: Model) {
  return (
    source.length === model.templates.length &&
    source.every((s, i) => {
      const t = model.templates[i];
      const b = s.browser;
      return (
        s.name === t.name &&
        s.front === t.config.qFormat &&
        s.back === t.config.aFormat &&
        (s.targetDeckId === undefined ||
          (s.targetDeckId ?? "0") === (t.config.targetDeckId ?? "0")) &&
        (!b ||
          (b.front === t.config.qFormatBrowser &&
            b.back === t.config.aFormatBrowser &&
            b.font === t.config.browserFontName &&
            b.size === t.config.browserFontSize))
      );
    })
  );
}

function layoutOrder(model: Model, input: LayoutChange) {
  const order = input.templateOrder;
  if (!order) {
    if (
      model.templates.length !== input.templates.length ||
      input.templates.some((s, i) => s.name !== model.templates[i].name)
    )
      throw Error("The card types do not match the note type.");
    return model.templates.map((_, i) => i);
  }
  if (model.config.kind === "KIND_CLOZE")
    throw Error("Cloze note types generate their cards from deletion numbers.");
  const sources = order.filter((i): i is number => i !== null);
  if (
    !order.length ||
    order.length !== input.templates.length ||
    new Set(sources).size !== sources.length ||
    sources.some((i) => !Number.isInteger(i) || i < 0 || i >= model.templates.length)
  )
    throw Error("Invalid original card type positions.");
  const names = input.templates.map((t) => t.name.trim());
  // Field, template and model names cannot contain Anki’s record separator.
  // oxlint-disable-next-line no-control-regex
  if (names.some((n) => !n || /[\x00\x1f\n\r"]/u.test(n)))
    throw Error("Enter a card type name without quotes or line breaks.");
  if (new Set(names.map(tagCaseFold)).size !== names.length)
    throw Error("Each card type needs a unique name.");
  return order;
}
function applySources(core: CoreCollection, model: Model, input: LayoutChange) {
  requireRevision(
    core,
    input.modelId,
    input.revision,
    "This note type changed. Reopen the template editor to load its latest version.",
  );
  const order = layoutOrder(model, input);
  return {
    ...model,
    config: { ...model.config, css: input.css },
    templates: order.map((ord, i) => {
      const original = ord === null ? undefined : model.templates[ord];
      const t = input.templates[i];
      return {
        ...original,
        name: t.name,
        config: {
          ...(original?.config ?? { id: newPartId() }),
          qFormat: t.front,
          aFormat: t.back,
          ...(t.browser && browserConfig(t.browser)),
          ...(t.targetDeckId !== undefined && { targetDeckId: t.targetDeckId ?? "0" }),
        },
      };
    }),
  };
}
function validateDeckOverrides(
  core: CoreCollection,
  before: Model,
  after: Model,
  order?: LayoutChange["templateOrder"],
) {
  const changed = new Set<string>();
  for (const [i, template] of after.templates.entries()) {
    const index = order ? order[i] : i;
    const previous = index === null ? "0" : (before.templates[index].config.targetDeckId ?? "0");
    const target = template.config.targetDeckId ?? "0";
    if (target === previous) continue;
    if (before.config.kind === "KIND_CLOZE") throw Error("Cloze cards use the note’s deck.");
    if (target !== "0") changed.add(target);
  }
  if (changed.size) {
    const decks = regularDeckNames(core);
    for (const id of changed)
      if (!decks.some((d) => d.id === id))
        throw Error("The destination is unavailable. Choose an existing regular deck.");
  }
}

export function saveLayout(core: CoreCollection, input: LayoutChange) {
  const model = modelFor(core, input.modelId);
  if (!input.templateOrder && input.css === model.config.css && matching(input.templates, model))
    return;
  const next = applySources(core, model, input);
  validateDeckOverrides(core, model, next, input.templateOrder);
  if (input.templateOrder) {
    const keep = new Set(input.templateOrder);
    const removed = model.templates.flatMap((_, i) => (keep.has(i) ? [] : [i]));
    if (removed.length) {
      const counts = new Map(
        core
          .query(
            "SELECT c.ord,count(*) FROM cards c JOIN notes n ON n.id=c.nid WHERE n.mid=? GROUP BY c.ord",
            [input.modelId],
          )
          .map(([ord, count]) => [ord, count]),
      );
      if (
        removed.length !== input.confirmedRemovalCounts?.length ||
        removed.some((ord, i) => (counts.get(ord) ?? 0) !== input.confirmedRemovalCounts?.[i])
      )
        throw Error(
          "Review the affected cards before removing a card type. Reopen the template editor to update the counts.",
        );
    }
  }
  updateModel(core, next);
}
export function previewLayout(core: CoreCollection, input: Commands["previewLayout"]["input"]) {
  const model = applySources(core, modelFor(core, input.modelId), input);
  const template = input.templates[input.index];
  if (!Number.isInteger(input.index) || !template)
    throw Error("Choose a card type in this note type.");
  if (input.values.length !== model.fields.length)
    throw Error("The note fields have changed. Reopen the note editor.");
  const note = input.noteId
    ? core.invoke<Note>("GetNote", { nid: input.noteId })
    : core.invoke<Note>("NewNote", { ntid: model.id });
  if (note.notetypeId !== model.id) throw Error("The note type changed.");
  note.fields = input.values;
  note.tags = noteTags(input.tags);
  const deletions =
    model.config.kind === "KIND_CLOZE"
      ? [...new Set(core.invoke<{ numbers: number[] }>("ClozeNumbersInNote", note).numbers)].sort(
          (a, b) => a - b,
        )
      : [];
  const ordinal = deletions.length
    ? deletions.includes(input.ordinal + 1)
      ? input.ordinal
      : deletions[0] - 1
    : input.index;
  const face = renderFace(core, {
    note,
    ordinal,
    side: input.side,
    typedAnswer: input.typedAnswer,
    layout: { ...template, css: input.css, fillEmpty: input.values.every((value) => !value) },
  });
  return { ...face, ordinal, deletions, autoplay: false };
}
