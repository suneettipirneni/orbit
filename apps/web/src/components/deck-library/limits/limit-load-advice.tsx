import { FieldDescription, FieldGroup } from "@orbit/ui/components/ui/field";
import type { DraftLimits } from "./limit-fields";

export function dailyLoadAdvice(draft: DraftLimits) {
  const deckNew = draft.deckNew || draft.presetNew;
  const deckReview = draft.deckReview || draft.presetReview;
  const scopes = [
    { label: "Preset", newLimit: draft.presetNew, reviewLimit: draft.presetReview },
    { label: "This deck", newLimit: deckNew, reviewLimit: deckReview },
    {
      label: "Today only",
      newLimit: draft.todayNew || deckNew,
      reviewLimit: draft.todayReview || deckReview,
    },
  ];
  const warnings = scopes.filter(
    ({ newLimit, reviewLimit }) =>
      [newLimit, reviewLimit].every((v) => /^\d+$/.test(v) && Number(v) <= 9999) &&
      Math.min(9999, Number(newLimit) * 10) > Number(reviewLimit),
  );
  const grouped = new Map<string, (typeof scopes)[number]>();
  for (const scope of warnings) {
    const key = `${Number(scope.newLimit)}:${Number(scope.reviewLimit)}`;
    const existing = grouped.get(key);
    if (existing) existing.label += `, ${scope.label}`;
    else grouped.set(key, { ...scope });
  }
  return [...grouped.values()];
}

interface LimitLoadAdviceProps {
  /** Unsaved changes being edited. */
  draft: DraftLimits;
}

export function LimitLoadAdvice({ draft }: LimitLoadAdviceProps) {
  const scopes = dailyLoadAdvice(draft);
  if (!scopes.length) return null;
  return (
    <FieldGroup id="limit-load-advice" className="gap-1">
      {scopes.map(({ label, newLimit }) => (
        <FieldDescription key={label}>
          {label}: {Number(newLimit).toLocaleString()} new cards per day can build toward roughly{" "}
          {Math.min(9999, Number(newLimit) * 10).toLocaleString()} daily reviews. The review limit
          is below that planning estimate; actual workload varies.
        </FieldDescription>
      ))}
    </FieldGroup>
  );
}
