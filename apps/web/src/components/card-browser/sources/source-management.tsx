import { useRef, useState } from "react";
import type { DeckRow } from "@orbit/contracts";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { TagManagerDialog } from "../tag-catalog/manage-tags";
import { OrganizePanel } from "../../deck-library/organization/organize-panel";
import { useDeckOrganization } from "../../deck-library/organization/use-deck-organization";
import type { SourceNode } from "./source-nodes";
import { useSourceMove } from "./use-source-move";

export function useSourceManagement(decks: DeckRow[], refresh: () => void) {
  const [tag, setTag] = useState<string>();
  const trigger = useRef<HTMLElement | null>(null);
  const organization = useDeckOrganization(refresh, () => {});
  const moving = useSourceMove(refresh);
  const returnFocus = () =>
    trigger.current?.isConnected
      ? trigger.current
      : document.querySelector<HTMLElement>(
          '[aria-label="Browser sources"] [role="treeitem"][tabindex="0"]',
        );
  return {
    move: moving.busy ? undefined : moving.move,
    manage(node: SourceNode, target: HTMLElement) {
      trigger.current = target;
      if (node.deckId !== undefined) organization.open(node.deckId);
      else if (node.term?.kind === "tag") setTag(node.term.value);
    },
    content: (
      <>
        {(moving.message || moving.error) && (
          <Alert variant={moving.error ? "destructive" : "default"}>
            <AlertDescription>
              <span role="status">{moving.error || moving.message}</span>
              {moving.undo && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={moving.busy}
                  onClick={moving.undoMove}
                >
                  Undo branch move
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
        <TagManagerDialog
          open={tag !== undefined}
          initialName={tag}
          refresh={refresh}
          returnFocus={returnFocus}
          onOpenChange={(open) => {
            if (!open) setTag(undefined);
          }}
        />
        {organization.editing !== undefined && (
          <OrganizePanel
            deckId={organization.editing}
            decks={decks}
            wide={false}
            returnFocus={returnFocus}
            close={organization.close}
            saved={organization.saved}
          />
        )}
        {(organization.result || organization.error) && (
          <Alert variant={organization.error ? "destructive" : "default"}>
            <AlertDescription>
              <span role="status">{organization.error || organization.result?.message}</span>
              {organization.result?.ticket && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={organization.busy}
                  onClick={() => void organization.undo()}
                >
                  Undo
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
      </>
    ),
  };
}
