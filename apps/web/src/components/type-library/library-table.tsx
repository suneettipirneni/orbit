import { Badge } from "@orbit/ui/components/ui/badge";
import { Braces, Layers2, PanelsTopLeft } from "lucide-react";
import { itemColor } from "../../lib/item-color";
import { Button } from "@orbit/ui/button";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { entryKey, type CatalogEntry } from "./catalog-entry";

export function LibraryTable({
  entries,
  selected,
  choose,
}: {
  entries: CatalogEntry[];
  selected?: string;
  choose: (entry: CatalogEntry) => void;
}) {
  const templates = entries[0]?.index >= 0;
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
              <TableHead scope="col" className="type-number">
                Templates
              </TableHead>
            )}
            <TableHead scope="col" className="type-number">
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
                    className="w-full justify-start px-0"
                    aria-pressed={selected === key}
                    title={name}
                  >
                    <span className="type-symbol" data-tone={itemColor(type.name)}>
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="truncate">{name}</span>
                    {templates && <small className="type-mobile-context">{type.name}</small>}
                  </Button>
                </TableHead>
                <TableCell className="type-context" title={context}>
                  {templates ? (
                    context
                  ) : (
                    <div className="flex items-center gap-1 overflow-hidden">
                      {type.fields.map((field) => (
                        <Badge key={field.name} variant="secondary">
                          {field.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                </TableCell>
                {!templates && (
                  <TableCell className="type-number">{type.templates.length}</TableCell>
                )}
                <TableCell className="type-number">{type.notes.toLocaleString()}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
