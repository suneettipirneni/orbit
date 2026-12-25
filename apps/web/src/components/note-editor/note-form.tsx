import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { useEditorNavigation, type EditorNavigation } from "./use-editor-navigation";
import { Badge } from "@orbit/ui/components/ui/badge";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { DialogHeader, DialogTitle } from "@orbit/ui/components/ui/dialog";
import { FieldError, FieldGroup, FieldSet } from "@orbit/ui/components/ui/field";
import { usePreviewLayout } from "./use-preview-layout";
import { DraftPreview } from "./draft-preview";
import { useState, type Ref } from "react";
import type { EditableNote, NoteTemplate } from "@orbit/contracts";
import { Check, PanelRight, SquarePen } from "lucide-react";
import type { EntryControls, Snapshot } from "./entry-session";
import { useInitialFieldFocus } from "./use-initial-field-focus";
import { formatField, nextClozeNumber, type Format } from "./field-format";
import { FormatToolbar } from "./format-toolbar";
import { useNoteDraft } from "./use-note-draft";
import { EditorContext, type Destination } from "./editor-context";
import { TagEditor } from "./tag-editor";
import { DuplicateNotice } from "./duplicates/duplicate-notice";
import { NoteFooter } from "./note-footer";
import { MaskEditor } from "./occlusion/mask-editor";
import { NoteField } from "./note-field";

interface NoteFormProps {
  /** Reports the saved templates and their note type. */
  templatesSaved: (modelId: number, templates: NoteTemplate[]) => void;
  /** Whether the view is hosted inside another surface. */
  embedded?: boolean;
  /** Reference used to restore keyboard navigation. */
  navigationRef?: Ref<EditorNavigation>;
  /** Note associated with the current card or edit. */
  note: EditableNote;
  /** Target location for this operation. */
  destination?: Destination;
  /** Record selected for inspection. */
  entry?: EntryControls;
  /** Retains a snapshot of the draft for later use. */
  stash?: (snapshot?: Snapshot) => void;
  /** Whether the note form has other drafts. */
  hasOtherDrafts?: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function NoteForm({
  templatesSaved,
  embedded = false,
  navigationRef,
  note,
  destination,
  entry,
  stash,
  hasOtherDrafts,
  close,
  saved,
}: NoteFormProps) {
  const { draft, dispatch, busy, dirty, ready, cancel, save, pin } = useNoteDraft({
    note,
    entry,
    destination,
    hasOtherDrafts,
    close: () => navigation.close(),
    saved: () => navigation.saved(),
  });
  const navigation = useEditorNavigation({
    navigation: navigationRef,
    busy,
    dirty: dirty || !!hasOtherDrafts,
    confirm: (confirm) => dispatch({ type: "discard", confirm }),
    close,
    saved,
  });
  const Title = embedded ? ScreenTitle : DialogTitle;
  const [active, setActive] = useState<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState<number>();
  const { open: preview, toggle: togglePreview } = usePreviewLayout(!embedded);
  const form = useInitialFieldFocus(setActive, !!entry?.count);
  const io = note.occlusionFields;
  function format(command: Format) {
    if (!active || busy || draft.discarding) return;
    try {
      formatField(active, command, draft.values);
    } catch (reason) {
      dispatch({
        type: "failed",
        message: reason instanceof Error ? reason.message : "Could not format the selection.",
      });
    }
  }
  const formatting = (
    <FormatToolbar
      active={active}
      report={(message) => dispatch({ type: "failed", message })}
      busy={(busy) => dispatch({ type: "upload", busy })}
      cloze={note.cloze && !io}
      suggest={!!active && !!note.fields.find((_, i) => active.id === "note-field-" + i)?.cloze}
      nextOrdinal={() => nextClozeNumber(draft.values)}
      disabled={!active || draft.saving || draft.discarding || draft.uploading}
      format={format}
    />
  );
  return (
    <form
      ref={form}
      className="note-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (
          note.cloze &&
          !io &&
          active === e.target &&
          !e.nativeEvent.isComposing &&
          (e.metaKey || e.ctrlKey) &&
          e.shiftKey &&
          e.code === "KeyC"
        ) {
          e.preventDefault();
          format(e.altKey ? "repeatCloze" : "cloze");
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (expanded !== undefined && !draft.discarding) setExpanded(undefined);
          else if (draft.discarding) navigation.keepEditing();
          else cancel();
        }
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          void save();
        }
      }}
    >
      <DialogHeader className="note-heading">
        <div className="flex items-center gap-2">
          <span className="editor-mark" aria-hidden="true">
            <SquarePen />
          </span>
          <Title id="edit-note-title">
            {entry?.copying ? "Create copy" : destination ? "Add note" : "Edit note"}
          </Title>
          {entry && entry.count > 0 && (
            <Badge role="status" variant="secondary" className="entry-receipt">
              <Check aria-hidden="true" />
              {entry.count} {entry.count === 1 ? "note added" : "notes added"}
            </Badge>
          )}
          <Toggle
            size="sm"
            type="button"
            className="ml-auto aria-pressed:bg-selected aria-pressed:text-accent-foreground"
            pressed={preview}
            onPressedChange={togglePreview}
          >
            <PanelRight />
            Preview
          </Toggle>
        </div>
      </DialogHeader>
      <div className="editor-workspace">
        <aside className="editor-properties" aria-label="Note properties">
          <EditorContext
            templatesSaved={templatesSaved}
            values={draft.values}
            tags={draft.tags}
            note={note}
            destination={
              destination && {
                ...destination,
                chooseModel(id) {
                  stash?.(dirty ? { values: draft.values, tags: draft.tags.trim() } : undefined);
                  destination.chooseModel(id);
                },
              }
            }
            disabled={busy || draft.discarding}
          />
          {expanded === undefined && (
            <FieldSet
              className="editor-property-tags min-w-0 max-w-full"
              disabled={draft.saving || draft.discarding}
            >
              <TagEditor
                value={draft.tags}
                deactivate={() => setActive(null)}
                change={(value) => dispatch({ type: "tags", value })}
              />
            </FieldSet>
          )}
        </aside>
        <div className="draft-columns" data-preview={preview}>
          <div className="draft-authoring bg-chrome">
            <div className="sr-only">
              <h3>Content</h3>
              <span>{note.fields.length} fields</span>
            </div>
            {!io && formatting}
            <div className="note-form-body px-3 py-3 sm:px-5 sm:py-4">
              <FieldSet className="gap-0" disabled={draft.saving || draft.discarding}>
                <FieldGroup
                  className="gap-0"
                  data-basic-fields={
                    (note.fields.length === 2 &&
                      note.fields[0].name === "Front" &&
                      note.fields[1].name === "Back") ||
                    undefined
                  }
                >
                  {io && expanded === undefined && (
                    <MaskEditor
                      activate={() => setActive(null)}
                      image={draft.values[io.image]}
                      masks={draft.values[io.masks]}
                      disabled={busy || draft.discarding}
                      changeImage={(html) =>
                        dispatch({ type: "field", index: io.image, value: html })
                      }
                      changeMasks={(value) => dispatch({ type: "field", index: io.masks, value })}
                      uploading={(busy) => dispatch({ type: "upload", busy })}
                      report={(message) => dispatch({ type: "failed", message })}
                    />
                  )}
                  {io && active && formatting}
                  {note.fields.map((field, index) =>
                    io && (index === io.image || index === io.masks) ? null : (
                      <NoteField
                        key={field.name}
                        expanded={expanded === index}
                        hidden={expanded !== undefined && expanded !== index}
                        onExpand={() => setExpanded(expanded === index ? undefined : index)}
                        field={field}
                        html={draft.values[index]}
                        index={index}
                        pinDisabled={busy || draft.discarding}
                        pin={entry ? () => pin(field.name, !field.sticky) : undefined}
                        disabled={draft.saving || draft.discarding || draft.transfer === "recovery"}
                        recovering={
                          destination || draft.transfer === "upload"
                            ? undefined
                            : (busy) => dispatch({ type: "recovery", busy })
                        }
                        activate={setActive}
                        change={(value) => dispatch({ type: "field", index, value })}
                      >
                        {index === 0 && !!draft.values[0]?.trim() && (
                          <DuplicateNotice
                            key={draft.values[0]}
                            firstField={draft.values[0]}
                            modelId={note.modelId}
                            noteId={note.id || undefined}
                          />
                        )}
                      </NoteField>
                    ),
                  )}
                </FieldGroup>
              </FieldSet>
              {draft.error && <FieldError>{draft.error}</FieldError>}
            </div>
          </div>
          {preview && (
            <DraftPreview
              key={note.modelId + ":" + note.revision}
              note={note}
              values={draft.values}
              tags={draft.tags}
            />
          )}
        </div>
      </div>
      <NoteFooter
        dirty={destination ? ready : dirty}
        entry={entry}
        discarding={draft.discarding}
        saving={draft.saving}
        mediaBusy={draft.uploading || draft.pinning}
        cardCount={note.cardCount}
        keepEditing={navigation.keepEditing}
        cancel={cancel}
        close={navigation.close}
      />
    </form>
  );
}
