import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import type { ReactNode } from "react";
import { Read } from "../../../lib/async-content";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import { useReducer } from "react";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import {
  joinDeckPath,
  normalizeDeckLeaf,
  submitCommand,
  type DeckOrganization,
  type DeckRow,
} from "@orbit/contracts";
import { request } from "../../../lib/api";
import { BranchPreview } from "./branch-preview";

interface Props {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Decks included in this organize panel. */
  decks: DeckRow[];
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: (path: string, originalPath: string, ticket?: string) => void;
  /** Restores focus to the originating control. */
  returnFocus?: () => HTMLElement | null;
}
const load = (deckId: number, signal?: AbortSignal) =>
  request("organizeDeckOptions", { deckId }, signal);
export function OrganizePanel(props: Props) {
  const { source: read } = useAsyncRead(load, props.deckId, 0);
  const frame = (message: ReactNode) => (
    <DetailDrawer
      open
      inline={props.wide}
      title="Organize deck"
      description=""
      closeIcon={<X />}
      returnFocus={props.returnFocus ?? (() => document.getElementById("deck-" + props.deckId))}
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      {message}
    </DetailDrawer>
  );
  return (
    <Read
      source={read}
      fallback={frame(<SkeletonRows aria-label="Loading deck locations" rows={3} />)}
      failure={(error) => frame(<p role="alert">{error}</p>)}
    >
      {(source) => <DeckForm {...props} source={source} />}
    </Read>
  );
}
interface Draft {
  /** Name identifying this organize panel. */
  name: string;
  /** Identifier of the immediate parent deck. */
  parentId: number | null;
  /** Failure to report for the current operation. */
  error: string;
}
interface DeckFormProps extends Props {
  /** Original deck form input before local changes. */
  source: DeckOrganization;
}

export function DeckForm({
  source,
  wide,
  close,
  saved,
  deckId,
  decks,
  returnFocus,
}: DeckFormProps) {
  const { pending: busy, run: execute } = useButtonAction();
  const [draft, patch] = useReducer((s: Draft, p: Partial<Draft>) => ({ ...s, ...p }), {
    name: source.name,
    parentId: source.parentId,
    error: "",
  });
  const parent = source.parents.find((entry) => entry.id === draft.parentId);
  const name = normalizeDeckLeaf(draft.name);
  const path = joinDeckPath(parent?.path, name);
  const valid = !!name && !draft.name.includes("::") && path !== source.path;
  async function submit() {
    if (!valid) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        const input = {
          name: draft.name,
          parentId: draft.parentId,
          parentPath: parent?.path ?? "",
        };
        const result = await submitCommand(
          source.ticket,
          (ticket) => request("organizeDeck", { ticket, ...input }, signal),
          (ticket) => request("organizeDeckResult", { ticket, ...input }, signal),
        );
        saved(result.path, source.path, result.canUndo ? source.ticket : undefined);
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return (
    <DetailDrawer
      open
      inline={wide}
      title="Organize deck"
      description={source.path}
      closeIcon={<X />}
      returnFocus={returnFocus ?? (() => document.getElementById("deck-" + deckId))}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      actions={
        <>
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="organize-deck" disabled={!valid}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </>
      }
    >
      <form
        id="organize-deck"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <FieldSet disabled={busy}>
          <LabeledField label="Deck name">
            {(id) => (
              <Input
                id={id}
                autoFocus
                value={draft.name}
                required
                onChange={(e) => patch({ name: e.target.value, error: "" })}
              />
            )}
          </LabeledField>
          <LabeledField
            label={
              <>
                <span id="parent-deck-label">Parent deck</span>
              </>
            }
          >
            {(id) => (
              <SelectField
                id={id}
                value={draft.parentId ?? ""}
                onValueChange={(selectionValue) =>
                  patch({ parentId: selectionValue ? Number(selectionValue) : null, error: "" })
                }
                items={[
                  { label: "Collection root", value: "" },
                  ...(source.parents.map((p) => ({
                    label: p.path.split("::").join(" / "),
                    value: p.id,
                  })) ?? []),
                ]}
              />
            )}
          </LabeledField>
        </FieldSet>
        {draft.name.includes("::") && <FieldError>Choose the parent deck separately.</FieldError>}
        <BranchPreview
          decks={decks}
          source={source}
          path={name ? path.split("::").join(" / ") : ""}
        />
        {draft.error && <FieldError>{draft.error}</FieldError>}
      </form>
    </DetailDrawer>
  );
}
