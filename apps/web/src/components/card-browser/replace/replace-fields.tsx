import { Search } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { Field, FieldLabel, FieldSet } from "@orbit/ui/components/ui/field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import type { BrowserMode } from "../use-card-search";
export interface ReplaceDraft {
  /** Whether the operation covers the full selection. */
  entire: boolean | null;
  /** Destination of the current operation. */
  target: string;
  /** Search expression used to narrow the results. */
  search: string;
  /** Text substituted for each match. */
  replacement: string;
  /** Treat the search text as a regular expression. */
  regex: boolean;
  /** Require matching letter case. */
  matchCase: boolean;
}
interface Props {
  /** Unsaved changes being edited. */
  draft: ReplaceDraft;
  /** Applies only the supplied changes to the draft. */
  patch: (value: Partial<ReplaceDraft>) => void;
  /** Note fields in schema order. */
  fields: string[];
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
  /** Whether the replace fields has selection. */
  hasSelection: boolean;
  /** Whether the operation covers the full selection. */
  entire: boolean;
  /** Whether a write is still in progress. */
  saving: boolean;
}
export function ReplaceFields({ draft, patch, fields, mode, hasSelection, entire, saving }: Props) {
  return (
    <FieldSet disabled={saving}>
      <Field>
        <FieldLabel htmlFor="replace-find">Find</FieldLabel>
        <InputGroup>
          <InputGroupInput
            type="search"
            id="replace-find"
            autoFocus
            required
            value={draft.search}
            onChange={(e) => patch({ search: e.target.value })}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
      </Field>
      <Field>
        <FieldLabel htmlFor="replace-with">Replace with</FieldLabel>
        <Input
          id="replace-with"
          value={draft.replacement}
          onChange={(e) => patch({ replacement: e.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="replace-scope">Scope</FieldLabel>
        <SelectField
          id="replace-scope"
          value={entire ? "all" : "selection"}
          onValueChange={(selectionValue) =>
            patch({ entire: selectionValue === "all", target: "allFields" })
          }
          items={[
            ...(hasSelection
              ? [
                  {
                    label: mode === "cards" ? "Checked cards’ notes" : "Checked notes",
                    value: "selection",
                  },
                ]
              : []),
            { label: "Entire collection", value: "all" },
          ]}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="replace-field">Field</FieldLabel>
        <SelectField
          id="replace-field"
          value={draft.target}
          onValueChange={(selectionValue) => patch({ target: selectionValue })}
          items={[
            { label: "All fields", value: "allFields" },
            { label: "Tags", value: "tags" },
            ...(fields.map((f) => ({ label: f, value: "field:" + f })) ?? []),
          ]}
        />
      </Field>
      <div className="replace-flags">
        <FieldLabel>
          <Checkbox
            checked={draft.matchCase}
            onCheckedChange={(checked) => patch({ matchCase: checked })}
          />
          Match case
        </FieldLabel>
        <FieldLabel>
          <Checkbox
            checked={draft.regex}
            onCheckedChange={(checked) => patch({ regex: checked })}
          />
          Regular expression
        </FieldLabel>
      </div>
      {draft.regex && (
        <p className="text-control text-muted-foreground">
          Use <code>$1</code> in the replacement to insert the first capture group.
        </p>
      )}
    </FieldSet>
  );
}
