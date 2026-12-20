import { FieldSet } from "@orbit/ui/components/ui/field";
import type { TypeChangeScope, TypeMapping, TypeConversion } from "@orbit/contracts";
import { MappingGroup } from "./mapping-group";
import type { CardBatch } from "../use-card-batch";

interface MappingFormProps {
  /** Restricts which records the operation can affect. */
  scope: TypeChangeScope;
  /** Correspondence between source and target fields. */
  mapping: TypeMapping;
  /** Group of records to process together. */
  batch: CardBatch;
  /** Destination of the current operation. */
  target: number;
  /** Values in display order. */
  values: TypeConversion;
  /** Reports the edited value to the owner. */
  change: (next: TypeConversion) => void;
  /** Whether this behavior is active. */
  enabled: boolean;
}

export function MappingForm({
  scope,
  mapping,
  batch,
  target,
  values,
  change,
  enabled,
}: MappingFormProps) {
  const { fields, cards } = values;
  const unused = mapping.sources.filter((_, i) => !fields.includes(i));
  const destination = scope.types.find((t) => t.id === target)!.name;
  return (
    <form
      id="convert-note-type"
      onSubmit={(e) => {
        e.preventDefault();
        if (enabled)
          void batch.convertType(
            { ticket: mapping.ticket, fields, cards },
            scope.notes,
            destination,
          );
      }}
    >
      <FieldSet disabled={batch.saving}>
        <MappingGroup
          title="Fields"
          targetLabel="New field"
          sourceLabel="Copy from"
          targets={mapping.fields}
          sources={mapping.sources}
          values={fields}
          empty="Leave empty"
          change={(fields) => change({ ...values, fields })}
        />
        {mapping.cloze ? (
          <p className="cloze-mapping">Anki handles card mapping for cloze note types.</p>
        ) : (
          <MappingGroup
            title="Card types"
            targetLabel="New card type"
            sourceLabel="Keep schedule from"
            targets={mapping.templates}
            sources={mapping.oldTemplates}
            values={cards}
            empty="New card"
            change={(cards) => change({ ...values, cards })}
          />
        )}
      </FieldSet>
      <div className="conversion-impact">
        {unused.length > 0 && (
          <p>
            Discarded fields · <strong>{unused.join(", ")}</strong>
          </p>
        )}
      </div>
    </form>
  );
}
