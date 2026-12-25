import { Braces, Layers2, PanelsTopLeft } from "lucide-react";
import { itemColor } from "../../lib/item-color";
import { Button } from "@orbit/ui/button";
import {
  Table,
  TableMeasure,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { entryKey, type CatalogEntry } from "./catalog-entry";

interface LibraryTableProps {
  /** Items returned in this page. */
  entries: CatalogEntry[];
  /** Current selection in the library table. */
  selected?: string;
  /** Reports the chosen item to the owner. */
  choose: (entry: CatalogEntry) => void;
}

export function LibraryTable({ entries, selected, choose }: LibraryTableProps) {
  const templates = entries[0]?.index >= 0;
  const largest = entries.reduce((max, { type }) => Math.max(max, type.notes), 0);
  return (
    <div className="type-results table-scroll" data-list="true">
      <Table className="type-table" aria-label={templates ? "Card templates" : "Note types"}>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{templates ? "Template" : "Note type"}</TableHead>
            <TableHead scope="col" className="type-context">
              {templates ? "Note type" : "Fields"}
            </TableHead>
            {!templates && (
              <TableHead scope="col" data-numeric className="type-number type-templates">
                Templates
              </TableHead>
            )}
            <TableHead scope="col" data-numeric className="type-number type-notes">
              Notes
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => {
            const { type, index } = entry;
            const key = entryKey(entry);
            const Icon = templates ? PanelsTopLeft : type.cloze ? Braces : Layers2;
            const name = templates ? type.templates[index].name : type.name;
            const context = templates
              ? type.name
              : type.fields.map((field) => field.name).join(" · ");
            return (
              <TableRow
                key={key}
                className={selected === key ? "selected" : undefined}
                data-state={selected === key ? "selected" : undefined}
                onClick={() => choose(entry)}
              >
                <TableHead scope="row">
                  <Button
                    id={"type-" + key}
                    variant="ghost"
                    className="h-auto w-full justify-start gap-2.5 border-x-0 px-0 py-1 text-left hover:bg-transparent"
                    aria-pressed={selected === key}
                    title={name}
                  >
                    <span className="type-symbol" data-tone={itemColor(type.name)}>
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="min-w-0 whitespace-normal wrap-anywhere">
                      {name}
                      <small className="type-mobile-context">
                        {templates
                          ? type.name
                          : type.templates.length +
                            (type.templates.length === 1 ? " template" : " templates")}
                      </small>
                    </span>
                  </Button>
                </TableHead>
                <TableCell className="type-context" title={context}>
                  <span className="type-field-list">{context}</span>
                </TableCell>
                {!templates && (
                  <TableCell className="type-number type-templates" data-numeric>
                    {type.templates.length}
                  </TableCell>
                )}
                <TableCell className="type-number type-notes">
                  <TableMeasure value={type.notes} max={largest}>
                    {type.notes.toLocaleString()}
                  </TableMeasure>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
