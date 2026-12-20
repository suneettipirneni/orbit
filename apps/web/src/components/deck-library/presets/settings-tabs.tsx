import { AutoAdvanceSettings } from "./auto-advance-settings";
import { EasyDays } from "./easy-days";
import { SelectField } from "@orbit/ui/components/select-field";
import { visibleSetting } from "./draft";
import { Fragment, useState, type ReactNode } from "react";
import { isMultiplier, multiplierRanges, type PresetKey } from "@orbit/contracts";
import { FieldLegend, FieldSet } from "@orbit/ui/components/ui/field";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@orbit/ui/components/ui/tabs";
import { Setting, type SettingProps } from "./setting";
const multipliers = Object.keys(multiplierRanges) as (keyof typeof multiplierRanges)[];
const sections = [
  {
    name: "Learning",
    keys: ["learnSteps", "relearnSteps", "graduatingIntervalGood", "graduatingIntervalEasy"],
    help: "Use s, m, h or d. Leave blank to skip steps.",
  },
  {
    name: "Reviews",
    keys: [
      "maximumReviewInterval",
      "minimumLapseInterval",
      "leechThreshold",
      "leechAction",
      ...multipliers,
    ],
  },
  {
    name: "Order",
    keys: [
      "newCardInsertOrder",
      "newCardGatherPriority",
      "newCardSortOrder",
      "newMix",
      "interdayLearningMix",
      "reviewOrder",
    ],
  },
  {
    name: "Siblings",
    keys: ["buryNew", "buryReviews", "buryInterdayLearning"],
    help: "Hide other cards from the same note until tomorrow after you study one.",
  },
  {
    name: "Audio",
    keys: ["disableAutoplay", "skipQuestionWhenReplayingAnswer"],
    help: "Applies to every deck using this preset. Audio can still be played manually.",
  },
  {
    name: "Timer",
    keys: ["capAnswerTimeToSecs", "showTimer", "stopTimerOnAnswer"],
    help: "The limit caps recorded time and the visible timer without ending the card. Stopping the visible timer on answer does not stop recorded review time.",
  },
] satisfies { name: string; keys: PresetKey[]; help?: string }[];
interface SettingsTabsProps extends SettingProps {
  /** Scheduler settings for the current preset. */
  scheduler: ReactNode;
  /** Whether the target retention is out of range. */
  invalidRetention: boolean;
}

export function SettingsTabs({ scheduler, invalidRetention, ...props }: SettingsTabsProps) {
  const [section, setSection] = useState("Learning");
  const options = [
    ...sections.map((s) => ({
      value: s.name,
      label: s.name + (s.keys.some((key) => props.errors.has(key)) ? " •" : ""),
    })),
    { value: "FSRS", label: invalidRetention ? "FSRS •" : "FSRS" },
  ];
  return (
    <Tabs value={section} onValueChange={setSection} className="min-w-0 gap-4">
      <SelectField
        aria-label="Scheduling section"
        className="w-full min-[561px]:hidden"
        items={options}
        value={section}
        onValueChange={setSection}
      />
      <TabsList aria-label="Scheduling settings" className="w-full max-[560px]:hidden">
        {sections.map((s) => (
          <TabsTrigger className="max-[479px]:px-1" key={s.name} value={s.name}>
            {s.name}
            {s.keys.some((key) => props.errors.has(key)) && (
              <span aria-label="Invalid setting">•</span>
            )}
          </TabsTrigger>
        ))}
        <TabsTrigger className="max-[479px]:px-1" value="FSRS">
          FSRS{invalidRetention && <span aria-label="Invalid retention">•</span>}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="FSRS">{scheduler}</TabsContent>
      {sections.map((s) => (
        <TabsContent key={s.name} value={s.name}>
          <div
            className={
              s.name === "Siblings" || s.name === "Audio" || s.name === "Timer"
                ? "divide-y"
                : "grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2"
            }
          >
            {s.keys
              .filter((key) => !isMultiplier(key) && visibleSetting(key, props.fsrs))
              .map((key) => (
                <Fragment key={key}>
                  <Setting field={key} {...props} />
                  {key === "relearnSteps" && (
                    <p
                      id="preset-steps-help"
                      className="col-span-full -mt-1 text-xs text-muted-foreground"
                    >
                      {props.fsrs
                        ? "Use s, m, h or d. Leave blank for FSRS to schedule these steps."
                        : s.help}
                    </p>
                  )}
                </Fragment>
              ))}
          </div>
          {s.name === "Reviews" && !props.fsrs && (
            <FieldSet className="mt-4 gap-2 border-t pt-3">
              <FieldLegend variant="label">SM-2 multipliers</FieldLegend>
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2">
                {multipliers.map((key) => (
                  <Setting key={key} field={key} {...props} />
                ))}
              </div>
            </FieldSet>
          )}
          {s.name === "Reviews" && <EasyDays {...props} />}
          {s.name !== "Learning" && s.help && (
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{s.help}</p>
          )}
          {s.name === "Timer" && <AutoAdvanceSettings {...props} />}
        </TabsContent>
      ))}
    </Tabs>
  );
}
