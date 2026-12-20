import { FieldSet, FieldLegend } from "@orbit/ui/components/ui/field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { Input } from "@orbit/ui/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@orbit/ui/components/ui/radio-group";
import { PositionFields } from "./position-fields";
import type { ScheduleScope } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { modes, type Action, type useScheduleDraft } from "./use-schedule-draft";
interface ScheduleFormProps {
  /** Restricts which records the operation can affect. */
  scope: ScheduleScope;
  /** Unsaved changes being edited. */
  draft: ReturnType<typeof useScheduleDraft>;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Persists the current edits. */
  save: () => void;
}

export function ScheduleForm({ scope, draft, disabled, save }: ScheduleFormProps) {
  const { d, patch } = draft;
  return (
    <form
      id="schedule-cards"
      className="schedule-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <FieldSet disabled={disabled}>
        <FieldLabel>
          <span id="schedule-action-label">Action</span>
          <SelectField
            aria-labelledby="schedule-action-label"
            value={d.action}
            onValueChange={(selectionValue) => patch({ action: selectionValue as Action })}
            items={Object.entries(modes).map(([mode, label]) => ({ label: label, value: mode }))}
          />
        </FieldLabel>
        {d.action === "due" && (
          <>
            <FieldLabel>
              Days from today
              <Input
                required
                value={d.days}
                onChange={(e) => patch({ days: e.target.value })}
                aria-describedby="due-hint"
              />
            </FieldLabel>
            <div className="due-presets">
              {(
                [
                  ["Today", "0"],
                  ["Tomorrow", "1"],
                  ["In a week", "7"],
                ] as const
              ).map(([label, days]) => (
                <Button key={days} variant="outline" type="button" onClick={() => patch({ days })}>
                  {label}
                </Button>
              ))}
            </div>
            <p id="due-hint">
              Enter <code>3-7</code> to spread cards over a range. Enter <code>7!</code> to also set
              a seven-day interval.
            </p>
          </>
        )}
        {d.action === "reposition" && <PositionFields scope={scope} draft={draft} />}
        {d.action === "reset" && (
          <>
            <FieldLabel className="schedule-check">
              <Checkbox
                checked={d.restorePosition}
                onCheckedChange={(checked) => patch({ restorePosition: checked })}
              />
              Restore original position
            </FieldLabel>
            <FieldLabel className="schedule-check">
              <Checkbox
                checked={d.resetCounts}
                onCheckedChange={(checked) => patch({ resetCounts: checked })}
              />
              Reset repetition and lapse counts
            </FieldLabel>
            <p>Return the selected cards to the new queue. Their review history is retained.</p>
          </>
        )}
        {d.action === "grade" && (
          <>
            <FieldSet className="schedule-grades">
              <FieldLegend>Answer rating</FieldLegend>
              <RadioGroup
                name="manual-rating"
                aria-label="Answer rating"
                value={d.rating}
                disabled={disabled}
                onValueChange={(rating) => patch({ rating })}
              >
                {(["Again", "Hard", "Good", "Easy"] as const).map((r) => (
                  <FieldLabel key={r}>
                    <RadioGroupItem value={r} />
                    {r}
                  </FieldLabel>
                ))}
              </RadioGroup>
            </FieldSet>
            <p>Record one answer for each selected card and update its schedule.</p>
          </>
        )}
      </FieldSet>
    </form>
  );
}
