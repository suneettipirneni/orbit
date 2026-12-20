import { validLimitPolicies } from "@orbit/contracts";
import { isDeepStrictEqual as equal } from "node:util";
import type { CoreCollection } from "@orbit/anki.js";
import type { Commands, DeckLimits, LimitOverrides } from "@orbit/contracts";
import { ticketBook } from "./tickets.ts";
import { studyTiming } from "../library.ts";
const fields = {
  deckNew: "new",
  deckReview: "review",
  todayNew: "newToday",
  todayReview: "reviewToday",
} as const;
type Key = keyof typeof fields;
type Values = Partial<Record<(typeof fields)[Key], number>> & {
  newTodayActive: boolean;
  reviewTodayActive: boolean;
};
interface Settings {
  /** Available deck configuration records. */
  allConfig: {
    config: { id: string; name: string; config: { newPerDay: number; reviewsPerDay: number } };
    useCount: number;
  }[];
  /** Currently selected deck in the collection. */
  currentDeck: { name: string; configId: string; limits: Values };
  /** Custom program used to transform scheduling choices. */
  cardStateCustomizer: string;
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Whether to check the quality of fitted FSRS parameters. */
  fsrsHealthCheck: boolean;
  /** Enforce ancestor limits when studying a subdeck. */
  applyAllParentLimits: boolean;
  /** Allow new cards after reaching the review limit. */
  newCardsIgnoreReviewLimit: boolean;
}
function read(core: CoreCollection, did: number, day: number) {
  const deck = core.invoke<{
    normal?: { newLimitToday?: { today: number }; reviewLimitToday?: { today: number } };
  }>("GetDeck", { did });
  if (!deck.normal) throw Error("Choose a regular deck to edit daily limits.");
  const settings = core.invoke<Settings>("GetDeckConfigsForUpdate", { did });
  const { limits, name, configId } = settings.currentDeck;
  const preset = settings.allConfig.find((p) => p.config.id === configId)!;
  const overrides: LimitOverrides = {
    deckNew: limits.new ?? null,
    deckReview: limits.review ?? null,
    todayNew: deck.normal.newLimitToday?.today === day ? (limits.newToday ?? null) : null,
    todayReview: deck.normal.reviewLimitToday?.today === day ? (limits.reviewToday ?? null) : null,
  };
  const source = {
    policy: {
      newCardsIgnoreReviewLimit: settings.newCardsIgnoreReviewLimit,
      applyAllParentLimits: settings.applyAllParentLimits,
    },
    path: name,
    presetId: Number(configId),
    preset: preset.config.name,
    presetDecks: preset.useCount,
    presetNew: preset.config.config.newPerDay,
    presetReview: preset.config.config.reviewsPerDay,
    overrides,
  };
  return { settings, preset: preset.config, source };
}
export function limitCommands(core: CoreCollection) {
  type Source = Omit<DeckLimits, "ticket">;
  const plans = ticketBook<{ id: number; day: number; source: Source; applied?: Source }>(
    "Daily limits",
  );
  return {
    deckLimits({ deckId }: { deckId: number }) {
      const day = studyTiming(core).today,
        { source } = read(core, deckId, day);
      return { ...source, ticket: plans.issue({ id: deckId, day, source }) };
    },
    saveDeckLimits(input: Commands["saveDeckLimits"]["input"]) {
      if (input.policy !== undefined && !validLimitPolicies(input.policy))
        throw Error("Check the collection limit rules.");
      const plan = plans.get(input.ticket);
      if (studyTiming(core).today !== plan.day)
        throw Error("The study day changed. Reopen Daily limits.");
      const { settings, preset, source: current } = read(core, plan.id, plan.day);
      const desired = {
        ...plan.source,
        policy: { ...plan.source.policy, ...input.policy },
        presetNew: input.preset?.new ?? plan.source.presetNew,
        presetReview: input.preset?.review ?? plan.source.presetReview,
        overrides: input.overrides,
      };
      if (
        desired.presetNew === plan.source.presetNew &&
        desired.presetReview === plan.source.presetReview
      )
        current.presetDecks = plan.source.presetDecks;
      if (equal(plan.applied, desired) && equal(current, desired)) return null;
      if (plan.applied || !equal(current, plan.source))
        throw Error("The deck limits changed. Reopen Daily limits.");
      if (equal(current, desired)) return null;
      preset.config.newPerDay = desired.presetNew;
      preset.config.reviewsPerDay = desired.presetReview;
      const { limits } = settings.currentDeck;
      for (const key of Object.keys(fields) as Key[]) {
        const field = fields[key],
          v = input.overrides[key];
        if (current.overrides[key] === v) continue;
        if (v === null) delete limits[field];
        else limits[field] = v;
        if (field === "newToday") limits.newTodayActive = v !== null;
        if (field === "reviewToday") limits.reviewTodayActive = v !== null;
      }
      const { cardStateCustomizer, fsrs, fsrsHealthCheck } = settings;
      core.invoke("UpdateDeckConfigs", {
        targetDeckId: plan.id,
        configs: [preset],
        limits,
        cardStateCustomizer,
        fsrs,
        fsrsHealthCheck,
        ...desired.policy,
      });
      plan.applied = desired;
      return null;
    },
  };
}
