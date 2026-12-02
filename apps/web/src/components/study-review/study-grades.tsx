import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { Button } from "@orbit/ui/button";
import { RotateCcw, Minus, Check, ChevronsUp, Volume2 } from "lucide-react";
export type Rating = 1 | 2 | 3 | 4;
const ratings = [
  ["Again", RotateCcw],
  ["Hard", Minus],
  ["Good", Check],
  ["Easy", ChevronsUp],
] as const;
interface Props {
  answer: boolean;
  disabled: boolean;
  intervals?: string[];
  replay?: () => void;
  reveal: () => void;
  rate: (value: Rating) => void;
}
export function StudyGrades({ answer, disabled, intervals, replay, reveal, rate }: Props) {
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
          {ratings.map(([label, Icon], index) => {
            const value = (index + 1) as Rating;
            return (
              <div key={value} className="study-grade" data-rating={value}>
                <Button
                  variant="secondary"
                  size="lg"
                  title={label + " (" + value + ")"}
                  aria-label={label}
                  aria-describedby={intervals?.[index] ? "study-interval-" + value : undefined}
                  disabled={disabled}
                  onClick={() => rate(value)}
                >
                  <Icon aria-hidden="true" className="size-3.5 max-[480px]:hidden" />
                  <span className="flex items-baseline gap-1.5 max-[480px]:flex-col max-[480px]:items-center max-[480px]:gap-0">
                    <span>{label}</span>
                    {intervals?.[index] && (
                      <span className="study-interval" id={"study-interval-" + value}>
                        {intervals[index]}
                      </span>
                    )}
                  </span>
                </Button>
              </div>
            );
          })}
        </ButtonGroup>
      ) : (
        <Button size="lg" title="Show answer (Space)" disabled={disabled} onClick={reveal}>
          Show answer
        </Button>
      )}
    </footer>
  );
}
