import { InlineCardPreview } from "../card-preview/inline-card-preview";
import { TypeActions } from "./type-actions";
import { SelectField } from "@orbit/ui/components/select-field";
import { Example } from "./example";
import { Braces, Pencil, X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { entryKey, type CatalogEntry } from "./catalog-entry";
interface TypeInspectorProps {
  /** Record selected for inspection. */
  entry: CatalogEntry;
  /** Profile that owns this collection or request. */
  profile?: string;
  /** Version used to detect changes to the type inspector. */
  revision: number;
  /** Zero-based position in the containing list. */
  index: number;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Opens the selected item for editing. */
  edit: () => void;
  /** Opens the field editor for the selected note type. */
  fields: () => void;
  /** Removes the current item. */
  remove: () => void;
  /** Restores the selected item. */
  restore: () => void;
  /** Opens the LaTeX settings for this note type. */
  latex: () => void;
  /** Starts adding an item. */
  add: () => void;
  /** Reports the chosen item to the owner. */
  select: (index: number) => void;
}

export function TypeInspector({
  entry,
  profile,
  revision,
  index,
  wide,
  close,
  edit,
  fields,
  remove,
  restore,
  latex,
  add,
  select,
}: TypeInspectorProps) {
  const { type } = entry,
    template = type.templates[Math.max(0, index)];
  return (
    <DetailDrawer
      inline={wide}
      open
      onOpenChange={(open) => {
        if (!open) {
          close();
          if (wide) document.getElementById("type-" + entryKey(entry))?.focus();
        }
      }}
      returnFocus={() => document.getElementById("type-" + entryKey(entry))}
      closeIcon={<X />}
      accessory={<TypeActions latex={latex} restore={restore} remove={remove} />}
      title={type.name}
      description={
        type.notes.toLocaleString() + " " + (type.notes === 1 ? "note" : "notes") + " in collection"
      }
      actions={
        <>
          <Button onClick={edit}>
            <Pencil />
            Edit template
          </Button>
          <Button variant="outline" onClick={add}>
            Add note
          </Button>
        </>
      }
    >
      <section className="type-section">
        <header>
          <h3>
            Card templates{" "}
            <span className="ml-1 text-caption font-normal text-muted-foreground">
              {type.templates.length}
            </span>
          </h3>
          <SelectField
            aria-label="Preview template"
            value={Math.max(0, index)}
            onValueChange={(selectionValue) => select(Number(selectionValue))}
            items={type.templates.map((t, i) => ({ label: t.name, value: i }))}
          />
        </header>
        {template && (
          <>
            <h4>{template.sample ? "Example card" : "Template source"}</h4>
            {template.sampleCardId ? (
              <InlineCardPreview
                cardId={template.sampleCardId}
                revision={revision}
                alternate="Text"
              >
                <Example profile={profile} template={template} />
              </InlineCardPreview>
            ) : (
              <Example profile={profile} template={template} />
            )}
          </>
        )}
      </section>
      <section className="type-section">
        <header>
          <h3>
            Fields{" "}
            <span className="ml-1 text-caption font-normal text-muted-foreground">
              {type.fields.length}
            </span>
          </h3>
          <Button variant="ghost" onClick={fields}>
            <Braces />
            Manage fields
          </Button>
        </header>
        <ol>
          {type.fields.map((f, i) => (
            <li key={f.name}>
              <small>{i + 1}</small>
              <span>{f.name}</span>
              {i === type.sort && <small>Sort field</small>}
              {f.required && <small>Required</small>}
            </li>
          ))}
        </ol>
      </section>
    </DetailDrawer>
  );
}
