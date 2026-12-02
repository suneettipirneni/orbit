import { LabeledField } from "@orbit/ui/components/labeled-field";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import { useReducer } from "react";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import type { DeckOrganization, DeckRow } from "@orbit/contracts";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../../card-browser/use-note-fields";
import { BranchPreview } from "./branch-preview";

interface Props {
  deckId: number;
  decks: DeckRow[];
  wide: boolean;
  close: () => void;
  saved: (path: string, originalPath: string, ticket?: string) => void;
  returnFocus?: () => HTMLElement | null;
}
const load = (deckId: number) => request("organizeDeckOptions", { deckId });
export function OrganizePanel(props: Props) {
  const { fields: source, error } = useBrowserDetails(load, props.deckId, 0);
  if (source) return <DeckForm {...props} source={source} />;
  return (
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
      <p role={error ? "alert" : "status"} className="py-3">
        {error || "Loading deck locations…"}
      </p>
    </DetailDrawer>
  );
}
interface Draft {
  name: string;
  parentId: number | null;
  busy: boolean;
  error: string;
}
function DeckForm({
  source,
  wide,
  close,
  saved,
  deckId,
  decks,
  returnFocus,
}: Props & { source: DeckOrganization }) {
  const [draft, patch] = useReducer((s: Draft, p: Partial<Draft>) => ({ ...s, ...p }), {
    name: source.name,
    parentId: source.parentId,
    busy: false,
    error: "",
  });
  const parent = source.parents.find((entry) => entry.id === draft.parentId);
  const name = draft.name.replace(/^[\s:]+|[\s:]+$/g, "").normalize("NFC");
  const path = parent ? parent.path + "::" + name : name;
  const valid = !!name && !draft.name.includes("::") && path !== source.path;
  async function submit() {
    if (!valid || draft.busy) return;
    patch({ busy: true, error: "" });
    try {
      const result = await request("organizeDeck", {
        ticket: source.ticket,
        name: draft.name,
        parentId: draft.parentId,
        parentPath: parent?.path ?? "",
      });
      saved(result.path, source.path, result.canUndo ? source.ticket : undefined);
    } catch (e) {
      patch({ busy: false, error: (e as Error).message });
    }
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
        if (!open && !draft.busy) close();
      }}
      actions={
        <>
          <Button variant="outline" disabled={draft.busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="organize-deck" disabled={!valid || draft.busy}>
            {draft.busy ? "Saving…" : "Save changes"}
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
        <FieldSet disabled={draft.busy}>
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
