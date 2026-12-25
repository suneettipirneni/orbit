import { Kbd } from "@orbit/ui/components/ui/kbd";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { Button } from "@orbit/ui/button";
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
  /** Shows the answer for the current card. */
  reveal: () => void;
  /** Applies the selected grade to the card. */
  rate: (value: Rating) => void;
}
export function StudyGrades({ answer, disabled, selected, intervals, reveal, rate }: Props) {
  return (
    <footer className="study-response">
      {answer ? (
        <ButtonGroup
          aria-label="Rate your answer"
          className="min-w-0 flex-1 gap-2 @max-[360px]:gap-1.5"
        >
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
                  size="lg"
                  title={label + " (" + value + ")"}
                  aria-label={label}
                  aria-describedby={intervals?.[index] ? "study-interval-" + value : undefined}
                  disabled={disabled}
                  onClick={() => rate(value)}
                >
                  <RatingMark value={value} />
                  <span className="flex min-w-0 flex-col items-start @max-[420px]:items-center">
                    <span>{label}</span>
                    {intervals?.[index] && (
                      <span className="study-interval" id={"study-interval-" + value}>
                        {intervals[index]}
                      </span>
                    )}
                  </span>
                  <Kbd aria-hidden="true" className="ml-auto @max-[540px]:hidden">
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
          className="h-11 gap-3 pr-4 pl-5 font-semibold"
          title="Show answer (Space)"
          disabled={disabled}
          onClick={reveal}
        >
          Show answer
          <Kbd aria-hidden="true" className="max-[480px]:hidden">
            Space
          </Kbd>
        </Button>
      )}
    </footer>
  );
}
