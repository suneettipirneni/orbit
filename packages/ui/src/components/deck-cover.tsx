import { cn } from "cn";

function NightSky() {
  return (
    <g className="cover-sky" fill="white">
      <path d="M21 12q.4 5 4 5-3.6.2-4 5-.4-4.8-4-5 3.6 0 4-5M73 30q.3 4 3 4-2.7.2-3 4-.3-3.8-3-4 2.7 0 3-4" />
      <circle cx="44" cy="9" r=".8" />
      <circle cx="77" cy="18" r="1.2" />
      <circle cx="9" cy="38" r=".9" />
      <circle cx="33" cy="32" r=".7" />
      <path stroke="white" opacity=".5" strokeWidth=".7" d="m14 31 14-11m32 3L78 8" />
    </g>
  );
}

/** Keep the same silhouette at every scale. Leave the fine detail to the session. */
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
  const peak = tone === "iris" || tone === "indigo" || tone === "lagoon";
  const planet = !tone || tone === "teal" || tone === "berry";
  return (
    <span
      aria-hidden="true"
      className={cn("deck-cover", className)}
      data-cover={tone}
      data-mini={mini || undefined}
      data-large={large || undefined}
    >
      <svg className="size-full" viewBox="0 0 90 110" fill="none">
        {large && <NightSky />}
        {planet ? (
          <g className="cover-orb" transform="rotate(-28 45 47)">
            <circle cx="45" cy="47" r="22" fill="#fff9ed" />
            <path d="M23 47a22 22 0 0 0 44 0q-20 6-44 0" fill="var(--cover)" opacity=".38" />
            <path
              d="M23 39C-12 43-10 56 45 56S102 43 67 39"
              stroke="white"
              strokeWidth={large ? 2 : 4}
            />
            {large && (
              <path d="M19 38C-18 42-14 59 45 59S108 42 71 38" stroke="white" opacity=".55" />
            )}
          </g>
        ) : (
          <circle
            className="cover-orb"
            cx={peak ? 61 : 33}
            cy="43"
            r={large ? 14 : 17}
            fill="#fff8df"
          />
        )}
        {peak ? (
          <>
            <path fill="var(--cover)" d="M0 65 14 49 25 59 38 39 53 61 64 54 90 70V110H0Z" />
            <path fill="#fff" opacity=".8" d="m20 66 18-27 15 22-13-12 2 10-7-7-4 7-1-3Z" />
            <path fill="var(--deep)" opacity=".55" d="m0 62 26 12 16-9 13 2 35-21v64H0Z" />
          </>
        ) : (
          <path fill="var(--cover)" d="M0 62Q18 56 36 69T90 60V110H0Z" />
        )}
        <path fill="var(--shadow-ridge)" d="M0 72Q18 68 45 81Q72 70 90 68V110H0Z" />
        {large && (
          <path
            fill="var(--horizon)"
            opacity=".85"
            d="M0 79Q60 78 48 83T51 90Q70 97 10 110H0Q63 99 41 91Q29 87 43 83T0 79"
          />
        )}
        <path fill="var(--deep)" d="M0 74Q14 76 29 89L0 107ZM90 78Q84 78 64 93T21 110H90Z" />
      </svg>
    </span>
  );
}
