import { Badge } from "@orbit/ui/components/ui/badge";
import { Button } from "@orbit/ui/button";
import { Example } from "./example";
import { LibraryTable } from "./library-table";
import { itemColor } from "../../lib/item-color";
import { Braces, Check, Layers2, PanelsTopLeft } from "lucide-react";
import { entryKey, type CatalogEntry } from "./catalog-entry";
export function LibraryResults({
  profile,
  entries,
  list,
  selected,
  choose,
}: {
  profile?: string;
  entries: CatalogEntry[];
  list: boolean;
  selected?: string;
  choose: (e: CatalogEntry) => void;
}) {
  if (list) return <LibraryTable entries={entries} selected={selected} choose={choose} />;
  return (
    <div className="type-results" data-list="false">
      {entries.map((entry) => {
        const { type, index } = entry,
          template = type.templates[Math.max(index, 0)],
          key = entryKey(entry);
        const Icon = index >= 0 ? PanelsTopLeft : type.cloze ? Braces : Layers2;
        return (
          <Button
            variant="outline"
            className="grid h-auto min-w-0 grid-cols-1 grid-rows-[auto_auto_1fr_auto] content-start items-start justify-items-stretch gap-3 p-4 text-left whitespace-normal rounded-xl shadow-none aria-pressed:border-primary/50 aria-pressed:bg-selected/20 aria-pressed:ring-1 aria-pressed:ring-primary/15"
            id={"type-" + key}
            key={key}
            aria-pressed={selected === key}
            onClick={() => choose(entry)}
          >
            <strong className="justify-between">
              <span className="type-symbol" data-tone={itemColor(type.name)}>
                <Icon aria-hidden="true" />
              </span>
              <span className="mr-auto">{index >= 0 ? template.name : type.name}</span>
              <Badge
                className={selected === key ? undefined : "invisible"}
                aria-hidden={selected !== key || undefined}
              >
                <Check aria-hidden="true" />
                <span className="sr-only">Selected</span>
              </Badge>
            </strong>
            <span className="type-subtitle">
              {index >= 0 ? type.name : type.fields.map((f) => f.name).join(" · ")}
            </span>
            {template && <Example profile={profile} template={template} />}
            <span className="type-count flex items-center justify-between gap-2">
              <span>
                {type.templates.length} {type.templates.length === 1 ? "template" : "templates"}
              </span>
              <Badge variant="secondary">
                {type.notes.toLocaleString()} {type.notes === 1 ? "note" : "notes"}
              </Badge>
            </span>
          </Button>
        );
      })}
    </div>
  );
}
