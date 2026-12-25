import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import { Button } from "@orbit/ui/button";
import type { EntryControls } from "./entry-session";
interface Props {
  /** Record selected for inspection. */
  entry?: EntryControls;
  /** Whether the current draft has unsaved changes. */
  dirty: boolean;
  /** Whether unsaved work is being discarded. */
  discarding: boolean;
  /** Whether a write is still in progress. */
  saving: boolean;
  /** Whether media operations are in progress. */
  mediaBusy: boolean;
  /** Number of cards associated with this entry. */
  cardCount: number;
  /** Returns to the editor with the draft intact. */
  keepEditing: () => void;
  /** Cancels the pending operation. */
  cancel: () => void;
  /** Dismisses the current surface. */
  close: () => void;
}
export function NoteFooter({
  dirty,
  entry,
  discarding,
  saving,
  mediaBusy,
  cardCount,
  keepEditing,
  cancel,
  close,
}: Props) {
  return (
    <DialogFooter className="note-footer m-0 shrink-0 flex-row flex-wrap items-center bg-surface px-3 py-3 sm:px-5">
      {discarding ? (
        <>
          <strong>Discard your changes?</strong>
          <Button variant="outline" type="button" data-dismiss autoFocus onClick={keepEditing}>
            Keep editing
          </Button>
          <Button type="button" onClick={close}>
            Discard changes
          </Button>
        </>
      ) : (
        <>
          <Button
            type="button"
            data-dismiss
            variant="outline"
            disabled={saving || mediaBusy}
            onClick={cancel}
          >
            {entry?.count ? "Close" : "Cancel"}
          </Button>
          {entry ? (
            <Field orientation="horizontal" className="ml-auto w-auto">
              <Checkbox
                id="keep-adding"
                checked={entry.keepAdding}
                disabled={saving || mediaBusy}
                onCheckedChange={(checked) => entry.toggle(checked)}
              />
              <FieldLabel htmlFor="keep-adding">Keep adding</FieldLabel>
            </Field>
          ) : (
            <span>{cardCount + (cardCount === 1 ? " linked card" : " linked cards")}</span>
          )}
          <Button
            type="submit"
            aria-keyshortcuts="Meta+Enter Control+Enter"
            disabled={!dirty || saving || mediaBusy}
          >
            {saving ? "Saving…" : entry?.copying ? "Add copy" : entry ? "Add note" : "Save changes"}
            <Kbd
              aria-hidden="true"
              className="border-transparent bg-white/15 text-current max-[640px]:hidden"
            >
              ⌘↵
            </Kbd>
          </Button>
        </>
      )}
    </DialogFooter>
  );
}
