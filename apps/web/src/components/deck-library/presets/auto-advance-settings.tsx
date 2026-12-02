import { FieldSet, FieldLegend, FieldDescription } from "@orbit/ui/components/ui/field";
import { Setting, type SettingProps } from "./setting";

export function AutoAdvanceSettings(props: SettingProps) {
  return (
    <div className="mt-4 border-t pt-4">
      <FieldSet className="min-w-0 gap-3">
        <FieldLegend variant="label">Auto advance</FieldLegend>
        <FieldDescription>
          Start from More in the review window. Zero seconds disables that side’s timer.
        </FieldDescription>
        <div className="grid min-w-0 grid-cols-2 gap-3">
          <Setting field="secondsToShowQuestion" {...props} />
          <Setting field="secondsToShowAnswer" {...props} />
          <Setting field="questionAction" {...props} />
          <Setting field="answerAction" {...props} />
        </div>
        <Setting field="waitForAudio" {...props} />
      </FieldSet>
    </div>
  );
}
