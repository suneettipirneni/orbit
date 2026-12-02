import { ChevronRight } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@orbit/ui/components/ui/collapsible";

export function ErrorDetails({ message }: { message: string }) {
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" />} className="group -ml-2">
        <ChevronRight className="group-aria-expanded:rotate-90" />
        Error details
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1 max-h-[28dvh] overflow-y-auto p-2 wrap-anywhere whitespace-pre-wrap select-text">
        {message}
      </CollapsibleContent>
    </Collapsible>
  );
}
