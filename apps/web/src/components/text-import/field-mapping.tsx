import { Card } from "@orbit/ui/components/ui/card";
import { SelectField } from "@orbit/ui/components/select-field";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { mapType, regularColumns } from "./mapping";
import type { ImportOptions, TextPreview } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";

interface FieldMappingProps {
  /** File selected for this operation. */
  file: TextPreview;
  /** Settings that control this operation. */
  options: ImportOptions;
  /** Applies only the supplied changes to the draft. */
  patch: (change: Partial<ImportOptions>) => void;
}

export function FieldMapping({ file, options: o, patch }: FieldMappingProps) {
  const type = file.types.find((t) => t.id === o.typeId);
  const sample = file.rows[0] ?? [];
  function column(label: string, value: number, change: (n: number) => void) {
    return (
      <SelectField
        aria-label={label + " source column"}
        value={value}
        onValueChange={(selectionValue) => change(Number(selectionValue))}
        items={[
          { label: "Unmapped", value: 0 },
          ...file.labels.map((name, i) => ({
            label: name ? `${i + 1} · ${name}` : `Column ${i + 1}`,
            value: i + 1,
          })),
        ]}
      />
    );
  }
  const automatic = regularColumns(file, o);
  const fixed = [
    ["Note type", o.typeId ? 0 : file.typeColumn],
    ["Deck", o.deckId ? 0 : file.deckColumn],
    ["GUID", file.guidColumn],
    ...(!type ? automatic.map((n, i) => ["Note field " + (i + 1), n]) : []),
  ] as [string, number][];
  return (
    <Card className="min-w-0 gap-0 py-0">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2">
        <h2 className="text-section">Field mapping</h2>
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            patch({
              fields:
                o.typeId === file.defaults.typeId
                  ? file.defaults.fields
                  : mapType(file, { ...o, tagsColumn: file.defaults.tagsColumn }, o.typeId).fields,
              tagsColumn: file.defaults.tagsColumn,
            })
          }
        >
          Reset mapping
        </Button>
      </header>
      <Table viewport={{ className: "max-h-96" }}>
        <TableHeader>
          <TableRow>
            <TableHead>Destination</TableHead>
            <TableHead>File column</TableHead>
            <TableHead>Sample value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {type?.fields.map((field, i) => (
            <TableRow key={i}>
              <TableHead scope="row">{field}</TableHead>
              <TableCell>
                {column(field, o.fields[i] || 0, (n) =>
                  patch({ fields: o.fields.map((v, j) => (j === i ? n : v)) }),
                )}
              </TableCell>
              <TableCell>{sample[o.fields[i] - 1] || "—"}</TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableHead scope="row">Tags</TableHead>
            <TableCell>{column("Tags", o.tagsColumn, (n) => patch({ tagsColumn: n }))}</TableCell>
            <TableCell>{sample[o.tagsColumn - 1] || "—"}</TableCell>
          </TableRow>
          {fixed
            .filter(([, n]) => n > 0)
            .map(([label, n]) => (
              <TableRow key={label}>
                <TableHead scope="row">{label}</TableHead>
                <TableCell>
                  {n}
                  {file.labels[n - 1] && " · " + file.labels[n - 1]}
                </TableCell>
                <TableCell>{sample[n - 1] || "—"}</TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </Card>
  );
}
