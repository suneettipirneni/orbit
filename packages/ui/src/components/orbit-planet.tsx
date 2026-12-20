import { useId } from "react";

interface OrbitPlanetProps {
  /** Show the completion animation. */
  celebrate?: boolean;
}

/** Decorative companion for the two quiet ends of a study session. */
export function OrbitPlanet({ celebrate = false }: OrbitPlanetProps) {
  const id = useId();
  const ring = "url(#" + id + "-ring)";
  const star = "M0-9Q1-1 8 0 1 1 0 9-1 1-8 0-1-1 0-9Z";
  return (
    <svg
      className="orbit-planet"
      aria-hidden="true"
      viewBox="0 0 180 112"
      data-celebrate={celebrate || undefined}
    >
      <defs>
        <radialGradient id={id + "-sky"} cx=".34" cy=".2" r=".84">
          <stop stopColor="#81f5ff" />
          <stop offset=".33" stopColor="#3bb4ff" />
          <stop offset=".67" stopColor="#1376ff" />
          <stop offset=".91" stopColor="#3834d2" />
          <stop offset="1" stopColor="#9164fb" />
        </radialGradient>
        <linearGradient id={id + "-ring"} x2=".45" y2="1">
          <stop stopColor="#8679ff" />
          <stop offset=".55" stopColor="#d9daff" />
          <stop offset=".78" stopColor="#fff" />
          <stop offset="1" stopColor="#9acaFF" />
        </linearGradient>
      </defs>
      <g className="planet-body">
        <g transform="rotate(-15 90 60)" fill="none" stroke={ring}>
          <ellipse cx="90" cy="60" rx="63" ry="13" strokeWidth="6" />
          <ellipse cx="90" cy="60" rx="70" ry="16" strokeWidth="1" />
        </g>
        <circle cx="90" cy="55" r="42" fill={"url(#" + id + "-sky)"} />
        <path
          d="M64 32Q70 23 81 22"
          fill="none"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
          opacity=".55"
        />
        <g transform="rotate(-7 90 55)">
          <g fill="#ff9bb6">
            <ellipse cx="65" cy="56" rx="5.5" ry="3" />
            <ellipse cx="115" cy="56" rx="5.5" ry="3" />
          </g>
          <g className="planet-eyes" fill="#091953">
            {celebrate ? (
              <path
                d="M67 48q5-9 10 0m26 0q5-9 10 0"
                stroke="#091953"
                strokeWidth="4"
                fill="none"
                strokeLinecap="round"
              />
            ) : (
              <>
                <ellipse cx="72" cy="46" rx="3.7" ry="5.4" />
                <ellipse cx="108" cy="46" rx="3.7" ry="5.4" />
                <circle cx="73" cy="44" r="1.4" fill="white" />
                <circle cx="109" cy="44" r="1.4" fill="white" />
              </>
            )}
          </g>
          <path d="M82 52Q90 54 98 52C98 64 82 64 82 52Z" fill="#091953" />
          <path d="M85 59Q90 55 95 59Q90 63 85 59Z" fill="#ff8f99" />
        </g>
        <g transform="rotate(-15 90 60)" fill="none">
          <path d="M47 70Q90 80 133 70" stroke="#181687" strokeWidth="6" opacity=".33" />
          <path d="M27 60a63 13 0 0 0 126 0" stroke={ring} strokeWidth="6" />
          <path d="M20 60a70 16 0 0 0 140 0" stroke={ring} />
        </g>
      </g>
      <g className="planet-sparks">
        <path transform="translate(33 37)" d={star} fill="#ffc334" />
        <path transform="translate(140 15) scale(1.15)" d={star} fill="#ffc334" />
        <path transform="translate(146 81) scale(.8)" d={star} fill="#39dcb0" />
        <circle cx="45" cy="18" r="2.8" fill="#f880af" />
        <circle cx="45" cy="96" r="2.3" fill="#9f81fa" />
        <circle cx="160" cy="65" r="2.4" fill="#ff846c" />
        {celebrate && (
          <g strokeWidth="3.5" strokeLinecap="round">
            <path stroke="#a47aff" d="m14 56 6 1m138-30 5-4" />
            <path stroke="#ff6992" d="m121 96 4 6m-63-91-3-6" />
            <path stroke="#40d9ff" d="m28 100-4 4m90-92 3-4" />
          </g>
        )}
      </g>
    </svg>
  );
}
