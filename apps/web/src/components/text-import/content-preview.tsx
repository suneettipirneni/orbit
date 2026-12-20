import { Card } from "@orbit/ui/components/ui/card";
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

interface ContentPreviewProps {
  /** File selected for this operation. */
  file: TextPreview;
  /** Settings that control this operation. */
  options: ImportOptions;
}

export function ContentPreview({ file, options: o }: ContentPreviewProps) {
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
    <Card className="min-w-0 gap-0 py-0">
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
      <Table
        viewport={{ className: "max-h-96" }}
        aria-label="Content preview"
        className="import-sample"
      >
        <TableHeader>
          <TableRow>
            <TableHead className="w-10 text-right text-muted-foreground">#</TableHead>
            {displayed.map(([name], i) => (
              <TableHead key={i}>{name}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {file.rows.map((row, i) => (
            <TableRow key={i}>
              <TableHead
                scope="row"
                className="w-10 pt-2 text-right align-top font-normal text-muted-foreground"
              >
                {i + 1}
              </TableHead>
              {displayed.map(([, n], j) => (
                <TableCell
                  key={j}
                  title={row[n - 1]}
                  className="max-w-80 min-w-36 align-top whitespace-pre-wrap wrap-anywhere"
                >
                  {!raw && n === o.tagsColumn && j === mapped.length - 1 && row[n - 1]?.trim()
                    ? row[n - 1]
                        .trim()
                        .split(/\s+/)
                        .map((tag, index) => (
                          <Badge
                            variant="secondary"
                            className="me-1 mb-1 max-w-full truncate"
                            key={index}
                          >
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
    </Card>
  );
}
