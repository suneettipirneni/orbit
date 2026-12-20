import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import type { ScheduleScope } from "@orbit/contracts";
import type { useScheduleDraft } from "./use-schedule-draft";

interface PositionFieldsProps {
  /** Restricts which records the operation can affect. */
  scope: ScheduleScope;
  /** Unsaved changes being edited. */
  draft: ReturnType<typeof useScheduleDraft>;
}

export function PositionFields({ scope, draft }: PositionFieldsProps) {
  const { d, patch } = draft;
  return (
    <>
      <div className="schedule-positions">
        <FieldLabel>
          Start position
          <Input
            type="number"
            required
            min={0}
            max={1000000}
            value={d.start}
            onChange={(e) => patch({ start: e.target.value })}
          />
        </FieldLabel>
        <FieldLabel>
          Step
          <Input
            type="number"
            required
            min={1}
            max={10000}
            value={d.step}
            onChange={(e) => patch({ step: e.target.value })}
          />
        </FieldLabel>
      </div>
      <FieldLabel className="schedule-check">
        <Checkbox checked={d.random} onCheckedChange={(checked) => patch({ random: checked })} />
        Randomize order
      </FieldLabel>
      <FieldLabel className="schedule-check">
        <Checkbox checked={d.shift} onCheckedChange={(checked) => patch({ shift: checked })} />
        Shift existing positions
      </FieldLabel>
      <p>
        {scope.eligible
          ? scope.eligible.toLocaleString() +
            " eligible · Current queue " +
            scope.top.toLocaleString() +
            "–" +
            scope.bottom.toLocaleString()
          : "Select a new card outside a filtered deck to reposition."}
      </p>
      {d.shift && <p>Other new cards may move to make room.</p>}
    </>
  );
}
