import { useId } from "react";
import {
  numericRanges,
  durationRanges,
  isMultiplier,
  presetChoices,
  type PresetKey,
  type PresetSettings,
} from "@orbit/contracts";
import { Field, FieldLabel, FieldError, FieldDescription } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { Switch } from "@orbit/ui/components/ui/switch";
import { SelectField } from "@orbit/ui/components/select-field";
import { displayValue, type Draft } from "./draft";
import { settingAdvice } from "./setting-advice";

const labels = {
  fsrsParams6: "FSRS parameters",
  historicalRetention: "Historical retention",
  newCardInsertOrder: "New card insertion order",
  secondsToShowQuestion: "Question duration",
  secondsToShowAnswer: "Answer duration",
  waitForAudio: "Wait for audio to finish",
  questionAction: "Question action",
  answerAction: "Answer action",
  showTimer: "Show review timer",
  stopTimerOnAnswer: "Stop the visible timer on answer",
  capAnswerTimeToSecs: "Maximum recorded answer time",
  disableAutoplay: "Don’t play audio automatically",
  skipQuestionWhenReplayingAnswer: "Skip question audio when replaying the answer",
  easyDaysPercentages: "Easy days",
  paramSearch: "Training search",
  ignoreRevlogsBeforeDate: "Ignore cards reviewed before",
  learnSteps: "Learning steps",
  relearnSteps: "Relearning steps",
  graduatingIntervalGood: "Graduating interval",
  graduatingIntervalEasy: "Easy interval",
  minimumLapseInterval: "Minimum lapse interval",
  maximumReviewInterval: "Maximum review interval",
  leechThreshold: "Leech threshold",
  initialEase: "Starting ease",
  intervalMultiplier: "Interval modifier",
  hardMultiplier: "Hard interval",
  easyMultiplier: "Easy bonus",
  lapseMultiplier: "New interval after Again",
  leechAction: "Leech action",
  newCardGatherPriority: "Gather new cards by",
  newCardSortOrder: "Sort new cards by",
  reviewOrder: "Sort reviews by",
  newMix: "New cards",
  interdayLearningMix: "Interday learning cards",
  buryNew: "New siblings",
  buryReviews: "Review siblings",
  buryInterdayLearning: "Interday learning siblings",
} satisfies Record<PresetKey, string>;
export interface SettingProps {
  /** Value before the current edits. */
  original: PresetSettings;
  /** Unsaved changes being edited. */
  draft: Draft;
  /** Failures reported during processing. */
  errors: Map<PresetKey, string>;
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Opens the selected item for editing. */
  edit: (key: PresetKey, value: string | boolean) => void;
}
interface SettingFieldProps extends SettingProps {
  /** Field to display or modify. */
  field: PresetKey;
}
export function Setting({ field, original, draft, errors, fsrs, edit }: SettingFieldProps) {
  const id = useId();
  const label = labels[field];
  const value = draft[field] ?? displayValue(field, original[field]);
  const error = errors.get(field);
  const advice = settingAdvice(field, original, draft, fsrs);
  if (typeof value === "boolean")
    return (
      <Field orientation="horizontal" className="justify-between gap-3 py-2 pr-3">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Switch id={id} checked={value} onCheckedChange={(v) => edit(field, v)} />
      </Field>
    );
  const input = {
    id,
    value,
    "aria-invalid": !!error,
    "aria-describedby":
      [
        error && id + "-error",
        advice && id + "-advice",
        ["learnSteps", "relearnSteps"].includes(field) && "preset-steps-help",
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => edit(field, event.target.value),
  };
  const range =
    numericRanges[field as keyof typeof numericRanges] ??
    durationRanges[field as keyof typeof durationRanges];
  const choices = presetChoices[field as keyof typeof presetChoices];
  function options() {
    if (field !== "reviewOrder") return choices;
    return choices
      .filter((o) => fsrs || o.value === value || !o.value.includes("RETRIEVABILITY"))
      .map((o) => {
        if (fsrs && o.value.endsWith("EASE_ASCENDING"))
          return { ...o, label: "Highest difficulty first" };
        if (fsrs && o.value.endsWith("EASE_DESCENDING"))
          return { ...o, label: "Lowest difficulty first" };
        return o;
      });
  }
  return (
    <Field className="min-w-0 gap-1.5" data-invalid={!!error}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {range || isMultiplier(field) || field === "historicalRetention" ? (
        <InputGroup>
          <InputGroupInput
            {...input}
            inputMode={
              isMultiplier(field) || field in durationRanges || field === "historicalRetention"
                ? "decimal"
                : "numeric"
            }
            autoComplete="off"
          />
          <InputGroupAddon align={isMultiplier(field) ? "inline-start" : "inline-end"}>
            {field === "historicalRetention"
              ? "%"
              : isMultiplier(field)
                ? "×"
                : field === "leechThreshold"
                  ? "lapses"
                  : field === "capAnswerTimeToSecs" || field in durationRanges
                    ? "seconds"
                    : "days"}
          </InputGroupAddon>
        </InputGroup>
      ) : choices ? (
        <SelectField
          size="default"
          id={id}
          className="w-full min-w-0"
          value={value}
          aria-invalid={!!error}
          aria-describedby={input["aria-describedby"]}
          items={options()}
          onValueChange={(v) => edit(field, v)}
        />
      ) : (
        <Input {...input} autoComplete="off" spellCheck={false} placeholder="No steps" />
      )}
      {error && <FieldError id={id + "-error"}>{error}</FieldError>}
      {advice && <FieldDescription id={id + "-advice"}>{advice}</FieldDescription>}
    </Field>
  );
}
