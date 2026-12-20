import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import {
  Field,
  FieldDescription,
  FieldSet,
  FieldLegend,
  FieldGroup,
} from "@orbit/ui/components/ui/field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { useId } from "react";
import {
  exportFormats,
  type DeckRow,
  type ExportFormat,
  type ExportSelection,
  type ExportOption,
} from "@orbit/contracts";
import { formats, formatOptions, labels } from "./export-options";

interface Props {
  /** Format used to encode or present this data. */
  format: ExportFormat;
  /** Whether the current action is waiting for completion. */
  pending: boolean;
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Items included in the current selection. */
  selection?: ExportSelection;
  /** Decks included in this export fields. */
  decks: DeckRow[];
  /** Content to include in the export. */
  include: ExportOption[];
  /** Selects the format to use. */
  selectFormat: (format: ExportFormat) => void;
  /** Selects the deck to use. */
  selectDeck: (id?: number) => void;
  /** Switches the current selection or visibility. */
  toggle: (option: ExportOption) => void;
}
export function ExportFields({
  format,
  deckId,
  selection,
  decks,
  include,
  pending,
  selectFormat,
  selectDeck,
  toggle,
}: Props) {
  const group = useId();
  const count =
    format === "colpkg" || deckId === undefined
      ? decks.filter((d) => !d.parentId).reduce((sum, d) => sum + d.total, 0)
      : decks.find((d) => d.id === deckId)?.total;
  return (
    <div className="grid min-w-0 gap-5 @min-[540px]:grid-cols-2">
      <FieldGroup className="min-w-0 gap-5">
        <Field className="min-w-0 gap-2">
          <FieldLabel htmlFor={group + "-format"}>File type</FieldLabel>
          <SelectField
            id={group + "-format"}
            className="w-full min-w-0"
            value={format}
            disabled={pending}
            items={exportFormats
              .filter((key) =>
                key === "ankipatch" ? selection?.mode === "cards" : !selection || key !== "colpkg",
              )
              .map((key) => ({
                value: key,
                label: formats[key][0] + " (" + formats[key][1] + ")",
              }))}
            onValueChange={(value) => selectFormat(value as ExportFormat)}
          />
        </Field>
        {selection ? (
          <div className="flex flex-wrap items-baseline gap-x-2 text-control">
            <strong className="font-semibold">Scope</strong>
            <span>
              {selection.ids.length.toLocaleString()} selected{" "}
              {selection.ids.length === 1
                ? selection.mode === "cards"
                  ? "card"
                  : "note"
                : selection.mode}
            </span>
            {format === "apkg" && selection.mode === "cards" && (
              <small className="basis-full text-caption text-muted-foreground">
                Includes all cards from the selected notes.
              </small>
            )}
          </div>
        ) : (
          <Field className="min-w-0 gap-2">
            <FieldLabel htmlFor={group + "-scope"}>Scope</FieldLabel>
            <SelectField
              id={group + "-scope"}
              aria-describedby={group + "-count"}
              className="w-full"
              value={format === "colpkg" ? "" : (deckId ?? "")}
              disabled={format === "colpkg"}
              onValueChange={(selectionValue) =>
                selectDeck(selectionValue ? Number(selectionValue) : undefined)
              }
              items={[
                { label: "Entire collection", value: "" },
                ...(decks.map((d) => ({ label: "　".repeat(d.depth) + d.name, value: d.id })) ??
                  []),
              ]}
            />
            <FieldDescription id={group + "-count"}>
              {count === undefined
                ? "Deck unavailable"
                : count.toLocaleString() + " " + (count === 1 ? "card" : "cards")}
              {format !== "colpkg" && deckId !== undefined ? " · Includes subdecks" : ""}
            </FieldDescription>
          </Field>
        )}
      </FieldGroup>
      <FieldSet className="min-w-0 gap-3 @min-[540px]:border-l @min-[540px]:pl-5">
        <FieldLegend variant="label">Include</FieldLegend>
        {format === "ankipatch" && (
          <FieldDescription>Card identifiers and current suspension states only</FieldDescription>
        )}
        <FieldGroup className="gap-1">
          {formatOptions[format].map((key) => (
            <Field key={key} orientation="horizontal" className="min-h-8 gap-3 py-1">
              <Checkbox
                id={group + "-include-" + key}
                checked={include.includes(key)}
                onCheckedChange={() => toggle(key)}
              />
              <FieldLabel htmlFor={group + "-include-" + key}>{labels[key]}</FieldLabel>
            </Field>
          ))}
        </FieldGroup>
      </FieldSet>
      <Alert className="@min-[540px]:col-span-2">
        <AlertDescription>
          {format === "ankipatch"
            ? "Recipients can review both suspensions and unsuspensions before applying them."
            : format === "colpkg"
              ? "Importing this package replaces the destination collection."
              : format === "apkg"
                ? include.includes("scheduling")
                  ? "Keeps card intervals and review history in the package."
                  : "Cards in this package start as new when imported into an empty collection."
                : format === "notes"
                  ? "Writes one tab-separated row per note."
                  : "Writes each card’s question and answer as tab-separated text."}
        </AlertDescription>
      </Alert>
    </div>
  );
}
