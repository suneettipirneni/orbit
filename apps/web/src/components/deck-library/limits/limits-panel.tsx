import { LimitPolicies } from "./limit-policies";
import { FieldError } from "@orbit/ui/components/ui/field";
import type { ReactNode } from "react";
import { useReducer } from "react";
import { X } from "lucide-react";
import type { DeckLimits, LimitOverrides, LimitPolicies as Policies } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../../card-browser/use-note-fields";
import { LimitFields, type DraftLimits } from "./limit-fields";

interface Props {
  deckId: number;
  name: string;
  inline: boolean;
  close: () => void;
  refresh: () => void;
}
const load = (deckId: number) => request("deckLimits", { deckId });
function Frame({
  panel,
  actions,
  children,
  busy,
}: {
  panel: Props;
  actions?: ReactNode;
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <DetailDrawer
      density="compact"
      title="Daily limits"
      description={panel.name}
      closeIcon={<X />}
      open
      inline={panel.inline}
      returnFocus={() => document.getElementById("deck-" + panel.deckId)}
      onOpenChange={(open) => {
        if (!open && !busy) panel.close();
      }}
      actions={actions}
    >
      {children}
    </DetailDrawer>
  );
}
export function LimitsPanel(props: Props) {
  const { fields: source, error } = useBrowserDetails(load, props.deckId, 0);
  if (source) return <LimitsForm panel={{ ...props, name: source.path }} source={source} />;
  return (
    <Frame panel={props}>
      <p className="py-3" role={error ? "alert" : "status"}>
        {error || "Loading daily limits…"}
      </p>
    </Frame>
  );
}

const keys = ["deckNew", "deckReview", "todayNew", "todayReview"] as const;
function LimitsForm({ panel, source }: { panel: Props; source: DeckLimits }) {
  const initial = (key: keyof LimitOverrides) => source.overrides[key]?.toString() ?? "";
  const [draft, patch] = useReducer(
    (
      state: DraftLimits & { policy: Policies; busy: boolean; error: string },
      update: Partial<typeof state>,
    ) => ({
      ...state,
      ...update,
    }),
    {
      policy: source.policy,
      presetNew: String(source.presetNew),
      presetReview: String(source.presetReview),
      deckNew: initial("deckNew"),
      deckReview: initial("deckReview"),
      todayNew: initial("todayNew"),
      todayReview: initial("todayReview"),
      busy: false,
      error: "",
    },
  );
  const value = (key: keyof LimitOverrides) => (draft[key] === "" ? null : Number(draft[key]));
  const overrides: LimitOverrides = {
    deckNew: value("deckNew"),
    deckReview: value("deckReview"),
    todayNew: value("todayNew"),
    todayReview: value("todayReview"),
  };
  const preset = {
    ...(Number(draft.presetNew) !== source.presetNew ? { new: Number(draft.presetNew) } : {}),
    ...(Number(draft.presetReview) !== source.presetReview
      ? { review: Number(draft.presetReview) }
      : {}),
  };
  const shared = preset.new !== undefined || preset.review !== undefined;
  const policyChanged =
    draft.policy.newCardsIgnoreReviewLimit !== source.policy.newCardsIgnoreReviewLimit ||
    draft.policy.applyAllParentLimits !== source.policy.applyAllParentLimits;
  const changed =
    policyChanged || shared || keys.some((key) => overrides[key] !== source.overrides[key]);
  const presetValid = (["presetNew", "presetReview"] as const).every(
    (key) => /^\d+$/.test(draft[key]) && Number(draft[key]) <= 9999,
  );
  const valid =
    presetValid && keys.every((key) => /^\d*$/.test(draft[key]) && Number(draft[key]) <= 9999);
  async function save() {
    if (!valid || !changed || draft.busy) return;
    patch({ busy: true, error: "" });
    try {
      await request("saveDeckLimits", {
        ticket: source.ticket,
        overrides,
        ...(shared ? { preset } : {}),
        ...(policyChanged ? { policy: draft.policy } : {}),
      });
      panel.refresh();
      panel.close();
    } catch (error) {
      patch({ busy: false, error: (error as Error).message });
    }
  }
  return (
    <Frame
      panel={panel}
      busy={draft.busy}
      actions={
        <>
          {policyChanged && (
            <p role="status" className="limit-impact">
              Updates collection rules for all decks.
            </p>
          )}
          {shared && valid && (
            <p role="status" className="limit-impact">
              Updates the shared preset for {source.presetDecks.toLocaleString()}{" "}
              {source.presetDecks === 1 ? "deck" : "decks"}.
            </p>
          )}
          <Button variant="outline" disabled={draft.busy} onClick={panel.close}>
            Cancel
          </Button>
          <Button type="submit" form="deck-limits" disabled={!changed || !valid || draft.busy}>
            {draft.busy ? "Saving…" : "Save limits"}
          </Button>
        </>
      }
    >
      <form
        id="deck-limits"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <LimitFields
          source={source}
          shared={shared && valid}
          draft={draft}
          disabled={draft.busy}
          change={(key, value) => patch({ [key]: value })}
        />
        <LimitPolicies
          value={draft.policy}
          disabled={draft.busy}
          change={(policy) => patch({ policy })}
        />
        {!valid && <FieldError>Enter a whole number from 0 to 9999.</FieldError>}
        {draft.error && <FieldError>{draft.error}</FieldError>}
      </form>
    </Frame>
  );
}
