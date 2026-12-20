import { Badge } from "@orbit/ui/components/ui/badge";
import type { CardInfo } from "@orbit/contracts";
import { date, interval, number, percent } from "./format";

interface FactProps {
  /** Human-readable text identifying this control. */
  label: string;
  /** Current value presented by the control. */
  value: string | number;
}

export function Fact({ label, value }: FactProps) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
interface ScheduleProps {
  /** Card being displayed or edited. */
  card: CardInfo;
}

export function Schedule({ card }: ScheduleProps) {
  const queued = card.dueDate === null && card.duePosition !== null;
  return (
    <div className="grid content-start divide-y divide-line border-t border-line bg-chrome/40 @min-[800px]:border-t-0 @min-[800px]:border-l [&_section]:p-4 [&_header]:mb-3 [&_header]:flex [&_header]:items-center [&_header]:gap-2 [&_h3]:text-control [&_h3]:font-semibold [&_dl]:grid [&_dl]:grid-cols-2 [&_dl]:gap-x-4 [&_dl]:gap-y-3 [&_dd]:mt-1 [&_dd]:text-control [&_dd]:font-medium [&_dd]:tabular-nums">
      <section>
        <header>
          <h3>Schedule</h3>
          <Badge variant="secondary">{card.state}</Badge>
        </header>
        <dl>
          <Fact
            label={queued ? "New position" : "Next due"}
            value={card.dueDate !== null ? date(card.dueDate) : (card.duePosition ?? "—")}
          />
          <Fact label="Interval" value={interval(card.intervalDays * 86400)} />
          <Fact label="Reviews" value={card.reviews} />
          <Fact label="Lapses" value={card.lapses} />
        </dl>
      </section>
      <section>
        <header>
          <h3>FSRS memory</h3>
        </header>
        {card.memory || card.retrievability !== null ? (
          <dl>
            <Fact label="Difficulty" value={card.memory ? number(card.memory.difficulty) : "—"} />
            <Fact
              label="Stability"
              value={card.memory ? number(card.memory.stability) + " days" : "—"}
            />
            <Fact
              label="Retrievability"
              value={card.retrievability === null ? "—" : percent(card.retrievability)}
            />
          </dl>
        ) : (
          <p className="info-empty">No memory estimate for this card.</p>
        )}
      </section>
    </div>
  );
}
