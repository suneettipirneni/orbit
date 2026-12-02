import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { Field, FieldSet, FieldError } from "@orbit/ui/components/ui/field";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import { Pencil } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { useFieldForm, type FieldFormProps } from "./use-field-form";
import { FieldList } from "./field-list";
import { FieldOptions } from "./field-options";
export function FieldForm(props: FieldFormProps) {
  const { def, models, choose, close } = props;
  const { s, patch, dispatch, dirty, removed, leave, save } = useFieldForm(props);
  const field = s.rows.find((r) => r.key === s.selected)!;
  return (
    <>
      <div className="fields-scroll">
        <FieldSet className="gap-0" disabled={s.busy || s.confirm !== undefined}>
          <div className="field-type">
            <Field orientation="horizontal">
              <FieldLabel htmlFor="schema-model">Note type</FieldLabel>
              {s.renaming ? (
                <Input
                  id="schema-model"
                  aria-label="Note type name"
                  autoFocus
                  value={s.name}
                  onChange={(e) => patch({ name: e.target.value })}
                />
              ) : (
                <SelectField
                  id="schema-model"
                  aria-label="Note type"
                  value={def.modelId}
                  onValueChange={(selectionValue) => leave(Number(selectionValue))}
                  items={models.map((m) => ({
                    label: m.id === def.modelId ? s.name : m.name,
                    value: m.id,
                  }))}
                />
              )}
            </Field>
            <Button variant="outline" onClick={() => patch({ renaming: !s.renaming })}>
              <Pencil />
              {s.renaming ? "Done" : "Rename…"}
            </Button>
          </div>
          <FieldList
            rows={s.rows}
            selected={s.selected}
            sort={s.sort}
            select={(selected) => patch({ selected })}
            add={() => dispatch({ type: "add", defaults: def.defaults })}
            remove={() => dispatch({ type: "remove" })}
            move={(from, to) => dispatch({ type: "move", from, to })}
          />
          <FieldOptions
            disabled={s.busy || s.confirm !== undefined}
            field={field}
            sorting={s.sort === field.key}
            sort={() => patch({ sort: field.key })}
            update={(p) => dispatch({ type: "update", patch: p })}
          />
        </FieldSet>
      </div>
      <DialogFooter className="fields-footer m-0">
        {s.error && <FieldError>{s.error}</FieldError>}
        {s.confirm !== undefined ? (
          <>
            <p>
              {s.confirm === "remove"
                ? `Remove ${removed.map((f) => f.name).join(", ")} and its contents from ${def.notes} ${def.notes === 1 ? "note" : "notes"}?`
                : "Discard unsaved field changes?"}
            </p>
            <Button
              variant="outline"
              data-field-dismiss
              onClick={() => patch({ confirm: undefined })}
            >
              Keep editing
            </Button>
            <Button
              onClick={() => {
                if (s.confirm === "remove") void save();
                else if (typeof s.confirm === "number") choose(s.confirm);
                else close();
              }}
            >
              {s.confirm === "remove" ? "Remove fields and save" : "Discard changes"}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              disabled={s.busy}
              onClick={() => dispatch({ type: "update", patch: def.defaults })}
            >
              Reset field settings
            </Button>
            <Button
              variant="outline"
              data-field-dismiss
              disabled={s.busy}
              onClick={() => leave("close")}
            >
              Cancel
            </Button>
            <Button disabled={!dirty || s.busy} onClick={() => void save()}>
              {s.busy ? "Saving…" : "Save"}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}
