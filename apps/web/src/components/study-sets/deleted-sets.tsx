import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@orbit/ui/components/ui/collapsible";
import { Undo2, ChevronDown } from "lucide-react";
import type { Commands } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

type Library = Commands["studySets"]["output"];

// Send the exact deletion the user saw. An old window must not reverse a
// second deletion of the same set after an intervening restore.
interface DeletedSetsProps {
  /** Snapshot used to render the deleted sets. */
  data: Library;
  /** Reports that restoration completed. */
  restored: (name: string) => void;
  /** Reports a failure to the owner. */
  failed: (message: string) => void;
}

export function DeletedSets({ data, restored, failed }: DeletedSetsProps) {
  if (!data.deleted?.length) return null;
  return (
    <Collapsible className="mt-5 border-t pt-4">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group" />}>
        Recently deleted ({data.deleted.length})
        <ChevronDown className="group-aria-expanded:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="my-2 text-caption text-muted-foreground">
          Restore a set for 30 days after deletion. The cards stay in their decks.
        </p>
        <ul className="set-list">
          {data.deleted.map(({ id, name, count, deletedAt }) => (
            <li key={id} className="flex items-center gap-3 py-1">
              <span className="min-w-0 flex-1 truncate" title={name}>
                {name}
              </span>
              <span className="text-caption text-muted-foreground">
                {count.toLocaleString()} {count === 1 ? "card" : "cards"}
              </span>
              <Button
                variant="ghost"
                aria-label={"Restore " + name}
                action={async () => {
                  try {
                    await request("editStudySet", {
                      action: "restore",
                      collectionId: data.collectionId,
                      id,
                      deletedAt,
                    });
                    restored(name);
                  } catch (error) {
                    failed((error as Error).message);
                  }
                }}
              >
                <Undo2 /> Restore
              </Button>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
