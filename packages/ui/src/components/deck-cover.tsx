import { cn } from "cn";

/** A compact edition of the session artwork for lists and inspectors. */
export function DeckCover({
  tone,
  large = false,
  mini = false,
  className,
}: {
  tone?: string;
  large?: boolean;
  mini?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("deck-cover", className)}
      data-cover={tone}
      data-mini={mini || undefined}
      data-large={large || undefined}
    >
      <svg className="size-full text-white" viewBox="0 0 90 110" fill="none">
        <g transform="rotate(-32 45 55)" stroke="currentColor">
          {Array.from({ length: large ? 13 : 4 }, (_, i) => (
            <ellipse
              key={i}
              cx="45"
              cy="55"
              rx="68"
              ry={11 + i * (large ? 3 : 11)}
              strokeWidth={large ? 0.85 : 2.5}
              opacity={large ? 0.76 - i * 0.045 : 0.7 - i * 0.12}
            />
          ))}
        </g>
        <circle cx="45" cy="55" r={large ? 12 : 14} fill="currentColor" />
        {large && (
          <g fill="currentColor">
            <circle cx="20" cy="26" r="2.5" />
            <circle cx="74" cy="78" r="3.5" />
            <circle cx="26" cy="94" r="1.2" />
          </g>
        )}
      </svg>
    </span>
  );
}
