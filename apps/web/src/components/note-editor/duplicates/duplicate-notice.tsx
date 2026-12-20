import { Badge } from "@orbit/ui/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@orbit/ui/components/ui/collapsible";
import { Button } from "@orbit/ui/button";
import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { useDuplicateMatch } from "./use-duplicate-match";

interface Props {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Identifier of the underlying note. */
  noteId?: number;
  /** Contents of the first field used for duplicate detection. */
  firstField: string;
}
export function DuplicateNotice(props: Props) {
  const [index, setIndex] = useState(0);
  const response = useDuplicateMatch({ ...props, index });
  if (response?.error)
    return <p role="status">Could not check for matching notes. {response.error}</p>;
  const result = response?.result;
  if (!result?.match) return null;
  const { match } = result;
  const fields = match.fields.length === 1 ? match.fields : match.fields.slice(1);
  return (
    <Collapsible className="duplicate-notice">
      <CollapsibleTrigger render={<Button type="button" size="sm" variant="ghost" />}>
        <Copy aria-hidden="true" />
        <span>
          {result.total.toLocaleString()} matching {result.total === 1 ? "note" : "notes"}
        </span>
        <ChevronDown aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="duplicate-record" aria-live="polite">
        {result.total > 1 && (
          <div className="duplicate-pages">
            <span>
              Note {result.index + 1} of {result.total}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              aria-label="Previous matching note"
              disabled={result.index === 0}
              onClick={() => setIndex(result.index - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              aria-label="Next matching note"
              disabled={result.index + 1 >= result.total}
              onClick={() => setIndex(result.index + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
        <dl>
          <div>
            <dt>Deck</dt>
            <dd>{match.decks.join(", ") || "No cards"}</dd>
          </div>
          {fields.map((field) => (
            <div key={field.name}>
              <dt>{field.name}</dt>
              <dd dir="auto">{field.value || "—"}</dd>
            </div>
          ))}
          {match.tags.length > 0 && (
            <div>
              <dt>Tags</dt>
              <dd>
                <ul className="flex flex-wrap gap-1">
                  {match.tags.map((tag) => (
                    <li key={tag}>
                      <Badge variant="secondary">{tag}</Badge>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}
