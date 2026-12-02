import { Badge } from "@orbit/ui/components/ui/badge";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { regularColumns } from "./mapping";
import { useState } from "react";
import type { ImportOptions, TextPreview } from "@orbit/contracts";

export function ContentPreview({
  file,
  options: o,
}: {
  file: TextPreview;
  options: ImportOptions;
}) {
  const [raw, setRaw] = useState(false);
  const type = file.types.find((t) => t.id === o.typeId);
  const columns = file.labels.map((name, i) => [name || "Column " + (i + 1), i + 1] as const);
  const mapped: (readonly [string, number])[] = type
    ? type.fields.map((name, i) => [name, o.fields[i]])
    : regularColumns(file, o).map((n, i) => ["Field " + (i + 1), n]);
  if (!o.typeId && file.typeColumn) mapped.unshift(["Note type", file.typeColumn]);
  if (!o.deckId && file.deckColumn) mapped.push(["Deck", file.deckColumn]);
  if (o.tagsColumn) mapped.push(["Tags", o.tagsColumn]);
  const displayed = raw ? columns : mapped;
  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2">
        <h2 className="text-section">
          Content preview{" "}
          <small className="ml-2 text-xs font-normal text-muted-foreground">
            {file.rows.length} sample {file.rows.length === 1 ? "row" : "rows"}
          </small>
        </h2>
        <ViewSwitch
          label="Preview columns"
          value={raw}
          onChange={setRaw}
          options={[
            { label: "Mapped", value: false },
            { label: "Raw", value: true },
          ]}
        />
      </header>
      <div className="overflow-auto">
        <Table aria-label="Content preview">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12 text-muted-foreground">#</TableHead>
              {displayed.map(([name], i) => (
                <TableHead key={i}>{name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {file.rows.map((row, i) => (
              <TableRow key={i}>
                <TableHead scope="row" className="w-12 font-normal text-muted-foreground">
                  {i + 1}
                </TableHead>
                {displayed.map(([, n], j) => (
                  <TableCell key={j} title={row[n - 1]}>
                    {!raw && n === o.tagsColumn && j === mapped.length - 1 && row[n - 1]?.trim()
                      ? row[n - 1]
                          .trim()
                          .split(/\s+/)
                          .map((tag, index) => (
                            <Badge variant="secondary" key={index}>
                              {tag}
                            </Badge>
                          ))
                      : row[n - 1] || "—"}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
