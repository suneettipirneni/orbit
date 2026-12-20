import { useId, type CSSProperties } from "react";
import type { DeckArt } from "@orbit/contracts";

interface SceneProps extends Pick<DeckArt, "scene"> {
  /** Use the larger presentation. */
  large: boolean;
  /** Render artwork using the printed style. */
  printed: boolean;
}

const suns = {
  peaks: [65, 35, 10],
  hills: [31, 46, 12],
  forest: [51, 46, 9],
  waves: [23, 32, 8],
  city: [27, 50, 12],
};

export function Sky({ scene, large }: SceneProps) {
  const [x, y, radius] = suns[scene as keyof typeof suns];
  return (
    <>
      <g className="cover-orb" transform={`translate(${x} ${y})`}>
        {large && <circle r="42" fill="var(--sunlight)" />}
        <circle r={large ? radius : 13} fill="#fff4d6" />
      </g>
      {large && (
        <g fill="currentColor">
          <path
            opacity=".32"
            d="M0 30Q18 28 33 32L0 31ZM98 41Q70 38 46 42L76 41 53 43 93 42ZM0 48Q7 46 19 47T45 49L7 48 24 50 0 49Z"
          />
          <path
            stroke="currentColor"
            strokeWidth=".36"
            opacity=".6"
            d="M0 34h17m-9 1h22m33 3h22M44 45h19"
          />
        </g>
      )}
    </>
  );
}

interface HillsProps {
  /** Use the larger presentation. */
  large: boolean;
}

export function Hills({ large }: HillsProps) {
  return (
    <>
      <path fill="var(--far)" d="M0 51q10-3 19 1t19 2q12-6 25-5t27-7v70H0Z" />
      <path fill="var(--mid)" d="M0 49C29 51 28 66 56 60Q76 55 90 58V110H0Z" />
      <path fill="var(--far)" d="M0 77C32 54 69 74 90 53V110H0Z" />
      <path fill="var(--mid)" d="M0 60C24 68 39 89 90 73V110H0Z" />
      <path fill="var(--near)" d="M0 91C37 92 63 58 92 68V110H0Z" />
      {large && (
        <g fill="none" stroke="var(--horizon)" strokeWidth=".5" opacity=".52">
          <path d="M0 66Q24 76 30 82M0 70Q20 78 26 83M0 75Q9 78 19 85M0 80l12 6" />
          <path d="M92 67Q72 70 51 95M92 67Q81 70 61 98M92 67Q87 71 71 101M92 67Q90 77 81 102" />
        </g>
      )}
      <path fill="var(--deep)" d="M0 85C37 79 55 108 90 96V110H0Z" />
    </>
  );
}
export function Waves({ large }: HillsProps) {
  return (
    <>
      <path fill="var(--far)" d="M0 61q12-4 24 0t25-1l41-3v53H0Z" />
      <path fill="var(--mid)" d="M-4 82C37 89 34 34 76 49q-25 0-17 18 7 12 32-2v47H-4Z" />
      <path fill="var(--horizon)" d="M-4 76C34 81 36 37 70 47 43 44 42 88-4 84Z" />
      <path
        fill="currentColor"
        d="M25 68C39 57 44 40 65 45q11 2 13 12-5-6-8-4l3 4q-8-6-12-2l2 3q-6-3-9 3l-1-3q-4 1-9 9l1-5-6 5 1-4Z"
      />
      {large && (
        <g fill="currentColor">
          <circle cx="66" cy="60" r="1.4" />
          <circle cx="72" cy="63" r=".85" />
          <circle cx="80" cy="54" r="1" />
          <circle cx="53" cy="42" r="1.1" />
          <path
            fill="none"
            stroke="var(--horizon)"
            strokeWidth=".85"
            d="M8 89C40 88 47 65 52 63M57 61Q53 76 75 77M42 84Q49 78 53 70M0 68h13m-6-3h14"
          />
        </g>
      )}
      <path fill="var(--near)" d="M0 89C38 104 46 58 93 80V110H0Z" />
      <path fill="var(--far)" d="M0 98Q21 108 45 91T90 85Q73 81 51 95T0 98" />
      <path
        fill="var(--horizon)"
        d="M17 94C48 88 54 65 90 76Q71 74 65 79l1-2q-6 0-15 6l1-2Q31 94 17 94"
      />
    </>
  );
}

export function City({ large }: HillsProps) {
  return (
    <>
      <path
        fill="var(--far)"
        d="M0 82V42h9v10h6v12h8V54h6v8h4V49h10v9h6V43h8v19h6V52h13V40h9v14h5v28Z"
      />
      <path
        fill="var(--mid)"
        d="M0 82V65h9V48h9v19h7v-8l9-3v14h8V53h6v9h7V48h3v-6h2l2-11 2 11h2v6h3v20h6V56h10v12h5v14Z"
      />
      <path
        fill="var(--near)"
        d="M0 83V55h6v16h7v-9h8v13h9v-5h8v-7l9-4v12h7v-5h9v9h8V63h7v-3h5v11h7v39H0Z"
      />
      {large && (
        <g fill="var(--horizon)">
          <path
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="2 2.5"
            d="M12 52v9m3-7v4m1 10v6m3-8v6m9-11v7m13-2v10m3-12v8m16-22v11m4-13v16m-7 5v4m17-6v7m5-10v5"
          />
          <path d="M0 80h90v1H0Zm4 4h20l-15 1zm25 0h38l-18 1zm44 0h16l-16 1z" />
          <path
            opacity=".65"
            d="M10 87h13l-7 1zm3 4h6l-4 1zm25-4h7l-3 1zm17 1h13l-11 1zm1 4h8l-4 1zm13-2h14l-10 1zM7 99h9l-6 1zm29-4h22l-13 1z"
          />
        </g>
      )}
    </>
  );
}

export function Pines({ large }: HillsProps) {
  const pine =
    "M0 0l1 7 1 2-1 .2 2 4-1.5-.4 3 5-2.7-.9 2 4 2 1-3-.5 3 5-3-1 2 4 3 2-5-1 2 4 4 2-5-1 2 3 4 2-9-2v6h-2v-6l-8 2 4-4-3 1 4-6-4 1 5-6-3 1 3-6-3 1 4-5-2 .5 3-5-2 .6 2-4-1 .2 1-3Z";
  return (
    <g fill="var(--deep)">
      {large && (
        <g fill="var(--mid)">
          <path transform="translate(19 48) scale(.7 1.05)" d={pine} />
          <path transform="translate(24 59) scale(.62 .76)" d={pine} />
          <path transform="translate(31 65) scale(.42 .55)" d={pine} />
          <path transform="translate(61 61) scale(.5 .62)" d={pine} />
          <path transform="translate(67 50) scale(.75 .89)" d={pine} />
          <path transform="translate(89 42) scale(.82 1.22)" d={pine} />
        </g>
      )}
      <path transform="translate(5 24) scale(1.16 1.63)" d={pine} />
      <path transform="translate(15 44) scale(.9 1.2)" d={pine} />
      <path transform="translate(78 35) scale(1.12 1.27)" d={pine} />
    </g>
  );
}

export function Valley({ large, scene }: SceneProps) {
  return (
    <>
      <path fill="var(--far)" d="M0 55 12 45 17 47 24 42 52 58 63 52 73 47 77 48 90 38V82H0Z" />
      {scene === "peaks" ? (
        <>
          <path
            fill="var(--mid)"
            d="M0 65 14 52 19 51 32 35 36 33 39 26 48 41 52 39 59 50 62 51 70 61 90 53V78H0Z"
          />
          <path
            fill="var(--far)"
            d="M0 65 14 52 19 51 32 35 36 33 39 26 37 43 28 58 29 51 12 66Z"
          />
          <path
            fill="currentColor"
            d="M13 56 19 51 32 35 36 33 39 26 48 41 52 39 62 54 52 44 48 47 42 38 44 50 38 35 36 43 33 45 35 37 24 53 27 45Z"
          />
          {large && (
            <path
              fill="currentColor"
              opacity=".56"
              d="M25 58 37 42 31 53 32 49ZM40 45 46 55 43 52 44 57ZM52 47 60 57 55 53ZM3 63 14 52 11 57 16 55Z"
            />
          )}
        </>
      ) : (
        <path fill="var(--mid)" d="M0 52C19 51 32 63 45 64S76 42 90 47V80H0Z" />
      )}
      <path fill="var(--near)" d="M0 54 16 58 21 62 31 63 46 70 59 66 73 59 90 54V84H0Z" />
      <path fill="var(--water)" d="M0 72H90V110H0Z" />
      <path
        fill="var(--shadow-ridge)"
        opacity=".5"
        d="M0 72H29L46 74 22 75 41 76 16 79 42 82 14 86H0ZM90 72H68L54 74 70 75 49 77 90 82Z"
      />
      {large && (
        <path
          fill="currentColor"
          opacity=".8"
          d="M30 73h27l-15 .8Zm20 3h17l-12 .7Zm-22 4h24l-16 .7Zm15 4h26l-18 1ZM28 86h20l-13 1Zm7 4h26l-20 1Z"
        />
      )}
      {scene === "forest" && <Pines large={large} />}
      <path
        fill="var(--deep)"
        d="M0 75 17 80 24 84 39 86 12 89 0 92ZM90 76 67 81 58 87 46 89 54 90 16 110H90Z"
      />
      <path fill="var(--near)" d="M0 83 12 87 27 90 38 96 49 98 66 110H0Z" />
    </>
  );
}

// Local gradient IDs keep decks in a shared document independent of one another.
interface LightProps {
  /** Identifier for this light. */
  id: string;
}

export function Light({ id }: LightProps) {
  return (
    <defs>
      <radialGradient id={id + "sun"}>
        <stop stopColor="#fff2cb" stopOpacity=".72" />
        <stop offset="1" stopColor="#fff2cb" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={id + "far"} x2=".15" y2="1">
        <stop stopColor="var(--cover)" />
        <stop offset=".7" stopColor="var(--horizon)" />
      </linearGradient>
      <linearGradient id={id + "mid"} x2=".16" y2="1">
        <stop stopColor="var(--shadow-ridge)" />
        <stop offset=".53" stopColor="var(--cover)" />
        <stop offset="1" stopColor="var(--horizon)" />
      </linearGradient>
      <linearGradient id={id + "near"} x2=".23" y2="1">
        <stop stopColor="var(--deep)" />
        <stop offset="1" stopColor="var(--shadow-ridge)" />
      </linearGradient>
      <linearGradient id={id + "water"} x2="0" y2="1">
        <stop stopColor="var(--horizon)" />
        <stop offset=".5" stopColor="var(--cover)" />
        <stop offset="1" stopColor="var(--deep)" />
      </linearGradient>
    </defs>
  );
}

export function DeckLandscape(props: SceneProps) {
  const { scene, large, printed } = props;
  const id = useId();
  const light = large
    ? {
        "--sunlight": `url(#${id}sun)`,
        "--far": `url(#${id}far)`,
        "--mid": `url(#${id}mid)`,
        "--near": `url(#${id}near)`,
        "--water": `url(#${id}water)`,
      }
    : {
        "--far": "var(--cover)",
        "--mid": "var(--shadow-ridge)",
        "--near": "var(--deep)",
        "--water": "var(--horizon)",
      };
  return (
    <g style={light as CSSProperties}>
      {large && <Light id={id} />}
      {!printed && <Sky {...props} />}
      <g transform={printed ? "translate(0 41) scale(1 .63)" : undefined}>
        {scene === "waves" ? (
          <Waves large={large} />
        ) : scene === "city" ? (
          <City large={large} />
        ) : scene === "hills" ? (
          <Hills large={large} />
        ) : (
          <Valley {...props} />
        )}
      </g>
    </g>
  );
}
