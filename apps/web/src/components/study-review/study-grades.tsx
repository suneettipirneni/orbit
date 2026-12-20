import { Kbd } from "@orbit/ui/components/ui/kbd";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { Button } from "@orbit/ui/button";
import { Volume2 } from "lucide-react";
import {
  RatingMark,
  ratingName,
  ratingValues,
  type Rating,
} from "@orbit/ui/components/rating-mark";
export type { Rating };

interface Props {
  /** Whether the answer is visible. */
  answer: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Current selection in the study grades. */
  selected?: Rating;
  /** Intervals included in this study grades. */
  intervals?: string[];
  /** Replays the current card's audio. */
  replay?: () => void;
  /** Shows the answer for the current card. */
  reveal: () => void;
  /** Applies the selected grade to the card. */
  rate: (value: Rating) => void;
}
export function StudyGrades({
  answer,
  disabled,
  selected,
  intervals,
  replay,
  reveal,
  rate,
}: Props) {
  return (
    <footer className="study-response">
      {replay && (
        <Button
          size="icon"
          variant="ghost"
          aria-label="Replay audio"
          title="Replay audio (R)"
          onClick={replay}
        >
          <Volume2 />
        </Button>
      )}
      {answer ? (
        <ButtonGroup aria-label="Rate your answer" className="min-w-0 flex-1 gap-2">
          {ratingValues.map((value, index) => {
            const label = ratingName(value);
            return (
              <div
                key={value}
                className="study-grade"
                data-rating={value}
                data-selected={selected === value || undefined}
              >
                <Button
                  variant="outline"
                  size="lg"
                  title={label + " (" + value + ")"}
                  aria-label={label}
                  aria-describedby={intervals?.[index] ? "study-interval-" + value : undefined}
                  disabled={disabled}
                  onClick={() => rate(value)}
                >
                  <RatingMark value={value} />
                  <span className="flex min-w-0 flex-col items-start @max-[436px]:items-center">
                    <span>{label}</span>
                    {intervals?.[index] && (
                      <span className="study-interval" id={"study-interval-" + value}>
                        {intervals[index]}
                      </span>
                    )}
                  </span>
                  <Kbd aria-hidden="true" className="ml-auto @max-[631px]:hidden">
                    {value}
                  </Kbd>
                </Button>
              </div>
            );
          })}
        </ButtonGroup>
      ) : (
        <Button
          size="lg"
          className="h-10 gap-3 rounded-full px-5"
          title="Show answer (Space)"
          disabled={disabled}
          onClick={reveal}
        >
          Show answer{" "}
          <Kbd
            aria-hidden="true"
            className="border-transparent bg-white/15 text-current max-[480px]:hidden"
          >
            Space
          </Kbd>
        </Button>
      )}
    </footer>
  );
}
