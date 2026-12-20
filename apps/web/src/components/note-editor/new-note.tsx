import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { useReducer } from "react";
import type { CreationOptions, EditableNote, NoteTemplate } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { NoteForm } from "./note-form";
import { request } from "../../lib/api";
import { entryReducer, type EntryControls } from "./entry-session";

interface NewNoteProps {
  /** Reports the saved templates and their note type. */
  templatesSaved: (modelId: number, templates: NoteTemplate[]) => void;
  /** Settings that control this operation. */
  options: CreationOptions;
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function NewNote({ templatesSaved, options, deckId, close, saved }: NewNoteProps) {
  const [state, dispatch] = useReducer(entryReducer, {
    deckId: options.decks.find((d) => d.id === deckId)?.id ?? options.deckId,
    modelId: options.modelId,
    guid: options.guid,
    count: 0,
    keepAdding: false,
    drafts: {},
    baselines: options.copy
      ? { [options.modelId]: { values: options.copy.values, tags: options.copy.tags.join(" ") } }
      : {},
    pins: {},
  });
  const model = options.models.find((m) => m.id === state.modelId) ?? options.models[0];
  const deck = options.decks.find((d) => d.id === state.deckId) ?? options.decks[0];
  if (!deck || !model)
    return (
      <div className="p-4">
        <ScreenTitle as="h2" id="edit-note-title">
          Add note
        </ScreenTitle>
        <p>Create a deck and note type to add notes.</p>
        <Button onClick={close}>Close</Button>
      </div>
    );
  const baseline = state.baselines[model.id] ?? {
    values: model.fields.map((field) => field.html),
    tags: "",
  };
  const snapshot = state.drafts[model.id] ?? baseline;
  const pins = state.pins[model.id];
  const note: EditableNote = {
    id: 0,
    modelId: model.id,
    revision: "",
    deck: deck.name,
    noteType: model.name,
    cardCount: 0,
    occlusionFields: model.occlusionFields,
    cloze: model.cloze,
    fields: model.fields.map((f, i) => ({
      ...f,
      sticky: pins && Object.hasOwn(pins, f.name) ? pins[f.name] : f.sticky,
      html: snapshot.values[i] ?? f.html,
    })),
    tags: snapshot.tags.split(/\s+/).filter(Boolean),
    templates: model.templates,
  };
  const destination = {
    options,
    deckId: deck.id,
    modelId: model.id,
    chooseDeck: (id: number) => dispatch({ kind: "deck", id }),
    chooseModel: (id: number) => dispatch({ kind: "model", id }),
  };
  const finish = state.count ? saved : close;
  const entry: EntryControls = {
    copying: !!options.copy && state.count === 0 && model.id === options.modelId,
    guid: state.guid,
    count: state.count,
    keepAdding: state.keepAdding,
    baseline,
    toggle: (checked) => dispatch({ kind: "toggle", checked }),
    continued: (draft) => dispatch({ kind: "next", draft }),
    async pin(name, pinned, signal) {
      await request("setFieldPin", { modelId: model.id, name, pinned }, signal);
      dispatch({ kind: "pin", modelId: model.id, name, pinned });
    },
  };
  return (
    <NoteForm
      templatesSaved={templatesSaved}
      key={model.id + "/" + state.guid}
      entry={entry}
      note={note}
      destination={destination}
      stash={(snapshot) => dispatch({ kind: "stash", snapshot })}
      hasOtherDrafts={Object.keys(state.drafts).some((id) => Number(id) !== model.id)}
      close={finish}
      saved={saved}
    />
  );
}
