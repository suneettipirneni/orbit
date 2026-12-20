import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from "@orbit/ui/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { Input } from "@orbit/ui/components/ui/input";
import { Check, Tag } from "lucide-react";
import type { BatchTagSummary, TagMode } from "@orbit/contracts";
interface Props {
  /** Restricts which records the operation can affect. */
  scope: BatchTagSummary;
  /** Determines how to interpret the current input. */
  mode: TagMode;
  /** Switches to the requested mode. */
  setMode: (mode: TagMode) => void;
  /** Unsaved changes being edited. */
  draft: string;
  /** Replaces the pending edits. */
  setDraft: (draft: string) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}
export function TagSelectionFields({ scope, mode, setMode, draft, setDraft, disabled }: Props) {
  const tokens = draft.trim().split(/\s+/).filter(Boolean);
  const names = new Set(tokens.map((tag) => tag.toLowerCase()));
  return (
    <FieldSet disabled={disabled}>
      <FieldLegend className="sr-only">Bulk tag changes</FieldLegend>
      <ToggleGroup
        size="sm"
        spacing={0}
        value={[mode]}
        variant="outline"
        aria-label="Tag operation"
      >
        {(["add", "remove"] as const).map((value) => (
          <ToggleGroupItem
            value={value}
            type="button"
            key={value}
            onClick={() => {
              if (mode !== value) setMode(value);
            }}
          >
            {value === "add" ? "Add" : "Remove"}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Field className="gap-1">
        <FieldLabel htmlFor="batch-tags">
          {mode === "add" ? "Tags to add" : "Tags to remove"}
        </FieldLabel>
        <Input
          id="batch-tags"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-describedby="batch-tag-hint"
          placeholder="Enter tags separated by spaces"
        />
        <FieldDescription id="batch-tag-hint">
          {mode === "remove"
            ? "Removing a parent tag includes its subtags."
            : "Use :: for nested tags."}
        </FieldDescription>
      </Field>
      <section className="selection-tags">
        <h3>Tags on selected notes</h3>
        {scope.tags.length ? (
          <ul>
            {scope.tags.map((tag) => {
              const name = tag.name.toLowerCase();
              const chosen = names.has(name);
              const inherited =
                mode === "remove" &&
                tokens.some((parent) => name.startsWith(parent.toLowerCase() + "::"));
              return (
                <li key={tag.name}>
                  <Toggle
                    size="sm"
                    type="button"
                    pressed={chosen || inherited}
                    disabled={inherited}
                    title={inherited ? "Included with its parent tag" : undefined}
                    onClick={() =>
                      setDraft(
                        (chosen
                          ? tokens.filter((token) => token.toLowerCase() !== name)
                          : [...tokens, tag.name]
                        ).join(" "),
                      )
                    }
                  >
                    {chosen || inherited ? <Check /> : <Tag />}
                    <span>{tag.name}</span>
                    <small>
                      {tag.notes.toLocaleString()} of {scope.notes.toLocaleString()}{" "}
                      {scope.notes === 1 ? "note" : "notes"}
                    </small>
                  </Toggle>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted">These notes have no tags.</p>
        )}
      </section>
    </FieldSet>
  );
}
