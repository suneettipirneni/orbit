import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { noteRevision, noteTags, scalarOrder } from "../../editor-source.ts";
import { tagCaseFold } from "../../tag-case-fold.ts";
import { editReceipt } from "../edit-receipt.ts";
import { modelFor, updateModel, type Note } from "./model.ts";

type Draft = Commands["createNote"]["input"];
function validateText(fields: string[]) {
  if (!Array.isArray(fields) || fields.some((value) => typeof value !== "string"))
    throw Error("The fields do not match this note type.");
  if (fields.some((value) => value.includes("\0") || value.includes("\x1f")))
    throw Error("A field contains an unsupported control character.");
}
function sameText(first: string[], second: string[]) {
  return first.length === second.length && first.every((value, i) => value === second[i]);
}
function foldedTags(tags: string[]) {
  return [...new Set(tags.map(tagCaseFold))].sort(scalarOrder);
}

export function noteCommands(core: CoreCollection) {
  const previous = new Map<string, string>();
  const receipt = (input: Commands["saveNote"]["input"]) =>
    editReceipt(core, input.commandId, "note", [
      input.noteId,
      input.revision,
      input.fields,
      input.tags,
    ]);
  function saveDraft(draft: Draft) {
    if (!draft.guid || draft.guid.length > 16) throw Error("Invalid draft identifier.");
    const model = modelFor(core, draft.modelId);
    const deck = core.invoke<{ normal?: object }>("GetDeck", { did: draft.deckId });
    if (!deck.normal) throw Error("Choose an existing note type and regular deck.");
    if (
      !sameText(
        model.fields.map((f) => f.name),
        draft.names,
      ) ||
      draft.fields.length !== draft.names.length
    )
      throw Error("This note type changed. Reopen the editor to reload its fields.");
    validateText(draft.fields);
    const tags = noteTags(draft.tags);
    const prior = core.query("SELECT id FROM notes WHERE guid = ?", [draft.guid])[0];
    if (prior) {
      const note = core.invoke<Note>("GetNote", { nid: prior[0] });
      if (
        note.notetypeId !== model.id ||
        !sameText(note.fields, draft.fields) ||
        !sameText(foldedTags(note.tags), foldedTags(tags))
      )
        throw Error("This draft was already saved with different content.");
      return { model, note };
    }
    const occlusion = model.config.originalStockKind === "ORIGINAL_STOCK_KIND_IMAGE_OCCLUSION";
    if (occlusion) {
      const { fields } = core.invoke<{ fields: { image: number; occlusions: number } }>(
        "GetImageOcclusionFields",
        { notetypeId: model.id },
      );
      if (
        !/<img\b/i.test(draft.fields[fields.image]) ||
        !/\{\{c[1-9]\d*(?:,\d+)*::image-occlusion:/.test(draft.fields[fields.occlusions])
      )
        throw Error("Choose an image and add at least one mask.");
      if (draft.source) {
        const source = core.invoke<Note>("GetNote", { nid: draft.source.noteId });
        if (
          source.notetypeId !== model.id ||
          noteRevision(
            {
              id: Number(source.id),
              guid: source.guid,
              modelId: Number(source.notetypeId),
              values: source.fields,
              tags: source.tags,
            },
            draft.names,
          ) !== draft.source.revision
        )
          throw Error("The source note changed. Reopen Create copy.");
      }
    }
    const note = core.invoke<Note>("NewNote", { ntid: model.id });
    Object.assign(note, { guid: draft.guid, fields: draft.fields, tags });
    const { state } = core.invoke<{ state: string }>("NoteFieldsCheck", note);
    // A reordered occlusion type can start with its optional header. Its
    // required image and mask fields were checked by role above.
    if (state === "EMPTY") {
      if (!occlusion) throw Error("Fill in the first field before adding the note.");
    } else if (state !== "NORMAL" && state !== "DUPLICATE")
      throw Error("Check the cloze deletions and the fields used by the card template.");
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: draft.deckId });
    previous.set(model.id, note.guid);
    return { model, note: core.invoke<Note>("GetNote", { nid: noteId }) };
  }
  return {
    previousNotes: () => Object.fromEntries(previous) as Record<string, string>,
    createNote(input: Draft) {
      saveDraft(input);
      return null;
    },
    createNextNote(input: Draft) {
      const { model, note } = saveDraft(input);
      const { guid } = core.invoke<Note>("NewNote", { ntid: model.id });
      return {
        guid,
        values: note.fields.map((v, i) => (model.fields[i].config.sticky ? v : "")),
        tags: note.tags,
      };
    },
    saveNoteResult(input: Commands["saveNoteResult"]["input"]) {
      return receipt(input)?.saved ?? false;
    },
    saveNote(args: Commands["saveNote"]["input"]) {
      // Resolve a previous commit before comparing the revision. Even
      // our own successful edit changed that revision on the first try.
      const command = receipt(args);
      if (command?.saved) return null;
      const note = core.invoke<Note>("GetNote", { nid: args.noteId });
      const names = core.invoke<{ vals: string[] }>("GetFieldNames", {
        ntid: note.notetypeId,
      }).vals;
      if (
        noteRevision(
          {
            id: args.noteId,
            guid: note.guid,
            modelId: Number(note.notetypeId),
            values: note.fields,
            tags: note.tags,
          },
          names,
        ) !== args.revision
      )
        throw Error("This note changed in the collection. Reopen it to edit the latest version.");
      if (args.fields.length !== note.fields.length)
        throw Error("The fields do not match this note type.");
      validateText(args.fields);
      note.fields = args.fields;
      note.tags = noteTags(args.tags);
      if (command) command.commit({ notes: [note] });
      else core.invoke("UpdateNotes", { notes: [note] });
      return null;
    },
    setFieldPin({ modelId, name, pinned }: Commands["setFieldPin"]["input"]) {
      const model = modelFor(core, modelId);
      const field = model.fields.find((f) => f.name === name);
      if (!field)
        throw Error("This field changed. Reopen the editor to load the current note type.");
      if (field.config.sticky !== pinned) {
        field.config.sticky = pinned;
        updateModel(core, model);
      }
      return null;
    },
  };
}
