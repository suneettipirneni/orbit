import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { Read } from "../../../lib/async-content";
import { LimitPolicies } from "./limit-policies";
import { FieldError } from "@orbit/ui/components/ui/field";
import type { ReactNode } from "react";
import { useReducer } from "react";
import { X } from "lucide-react";
import type { DeckLimits, LimitOverrides, LimitPolicies as Policies } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { request } from "../../../lib/api";
import { LimitFields, type DraftLimits } from "./limit-fields";

interface Props {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Name identifying this limits panel. */
  name: string;
  /** Render in the surrounding flow. */
  inline: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
}
const load = (deckId: number, signal?: AbortSignal) => request("deckLimits", { deckId }, signal);
interface FrameProps {
  /** Currently selected panel. */
  panel: Props;
  /** Controls available for this item. */
  actions?: ReactNode;
  /** Content rendered inside this component. */
  children: ReactNode;
  /** Whether an operation is still in progress. */
  busy?: boolean;
}

export function Frame({ panel, actions, children, busy }: FrameProps) {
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
  const { source: read } = useAsyncRead(load, props.deckId, 0);
  const frame = (message: ReactNode) => <Frame panel={props}>{message}</Frame>;
  return (
    <Read
      source={read}
      fallback={frame(<SkeletonRows aria-label="Loading daily limits" rows={3} />)}
      failure={(error) => frame(<p role="alert">{error}</p>)}
    >
      {(source) => <LimitsForm panel={{ ...props, name: source.path }} source={source} />}
    </Read>
  );
}

const keys = ["deckNew", "deckReview", "todayNew", "todayReview"] as const;
interface LimitsFormProps {
  /** Currently selected panel. */
  panel: Props;
  /** Original limits form input before local changes. */
  source: DeckLimits;
}

export function LimitsForm({ panel, source }: LimitsFormProps) {
  const initial = (key: keyof LimitOverrides) => source.overrides[key]?.toString() ?? "";
  const { pending: busy, run: execute } = useButtonAction();
  const [draft, patch] = useReducer(
    (state: DraftLimits & { policy: Policies; error: string }, update: Partial<typeof state>) => ({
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
    if (!valid || !changed) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        await request(
          "saveDeckLimits",
          {
            ticket: source.ticket,
            overrides,
            ...(shared ? { preset } : {}),
            ...(policyChanged ? { policy: draft.policy } : {}),
          },
          signal,
        );
        panel.refresh();
        panel.close();
      } catch (error) {
        patch({ error: (error as Error).message });
      }
    });
  }
  return (
    <Frame
      panel={panel}
      busy={busy}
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
          <Button variant="outline" disabled={busy} onClick={panel.close}>
            Cancel
          </Button>
          <Button type="submit" form="deck-limits" disabled={!changed || !valid}>
            {busy ? "Saving…" : "Save limits"}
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
          disabled={busy}
          change={(key, value) => patch({ [key]: value })}
        />
        <LimitPolicies
          value={draft.policy}
          disabled={busy}
          change={(policy) => patch({ policy })}
        />
        {!valid && <FieldError>Enter a whole number from 0 to 9999.</FieldError>}
        {draft.error && <FieldError>{draft.error}</FieldError>}
      </form>
    </Frame>
  );
}
