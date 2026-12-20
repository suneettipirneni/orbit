import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@orbit/ui/components/ui/collapsible";
import { Button } from "@orbit/ui/button";
import { FileText, ChevronDown } from "lucide-react";
import type { CardInfo } from "@orbit/contracts";
interface NoteDetailsProps {
  /** Card being displayed or edited. */
  card: CardInfo;
}

export function NoteDetails({ card }: NoteDetailsProps) {
  return (
    <Collapsible className="card-note-details">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group" />}>
        <FileText />
        Note details
        <ChevronDown className="group-aria-expanded:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <dl>
          {[
            ...card.fields,
            { name: "Card ID", value: card.id },
            { name: "Note ID", value: card.noteId },
            { name: "Scheduling preset", value: card.preset },
          ].map((f, i) => (
            <div key={i}>
              <dt>{f.name}</dt>
              <dd dir="auto">{f.value || "—"}</dd>
            </div>
          ))}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}
