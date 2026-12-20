import { Card } from "@orbit/ui/components/ui/card";

import { Button } from "@orbit/ui/button";
import { Example } from "./example";
import { LibraryTable } from "./library-table";
import { itemColor } from "../../lib/item-color";
import { Braces, Check, Layers2, PanelsTopLeft } from "lucide-react";
import { entryKey, type CatalogEntry } from "./catalog-entry";
interface LibraryResultsProps {
  /** Profile that owns this collection or request. */
  profile?: string;
  /** Items returned in this page. */
  entries: CatalogEntry[];
  /** Ordered entries to display. */
  list: boolean;
  /** Current selection in the library results. */
  selected?: string;
  /** Reports the chosen item to the owner. */
  choose: (e: CatalogEntry) => void;
}

export function LibraryResults({ profile, entries, list, selected, choose }: LibraryResultsProps) {
  if (list) return <LibraryTable entries={entries} selected={selected} choose={choose} />;
  return (
    <div className="type-results" data-list="false">
      {entries.map((entry) => {
        const { type, index } = entry,
          template = type.templates[Math.max(index, 0)],
          key = entryKey(entry);
        const Icon = index >= 0 ? PanelsTopLeft : type.cloze ? Braces : Layers2;
        return (
          <Card key={key} className="gap-0 py-0 has-aria-pressed:ring-primary">
            <Button
              variant="ghost"
              className="grid h-auto min-w-0 grid-cols-1 grid-rows-[auto_auto_1fr_auto] content-start items-start justify-items-stretch gap-2.5 rounded-none p-4 text-left whitespace-normal aria-pressed:bg-selected/20 focus-visible:ring-inset"
              id={"type-" + key}
              aria-pressed={selected === key}
              onClick={() => choose(entry)}
            >
              <strong className="justify-between">
                <span className="type-symbol" data-tone={itemColor(type.name)}>
                  <Icon aria-hidden="true" />
                </span>
                <span className="mr-auto">{index >= 0 ? template.name : type.name}</span>
                <span
                  className={selected === key ? "text-primary" : "invisible"}
                  aria-hidden={selected !== key || undefined}
                >
                  <Check aria-hidden="true" />
                  <span className="sr-only">Selected</span>
                </span>
              </strong>
              <span className="type-subtitle">
                {index >= 0 ? type.name : type.fields.map((f) => f.name).join(" · ")}
              </span>
              {template && <Example profile={profile} template={template} />}
              <span className="type-count flex items-center justify-between gap-2">
                <span>
                  {type.templates.length} {type.templates.length === 1 ? "template" : "templates"}
                </span>
                <span>
                  {type.notes.toLocaleString()} {type.notes === 1 ? "note" : "notes"}
                </span>
              </span>
            </Button>
          </Card>
        );
      })}
    </div>
  );
}
