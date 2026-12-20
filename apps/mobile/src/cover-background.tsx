import { CoverVector } from "./cover-vector";
import type { DeckArt } from "@orbit/contracts";
import {
  Svg,
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
  Rect,
  Pattern,
  Path,
  Circle,
} from "react-native-svg";
import { StyleSheet, View } from "react-native";
import { palette, scenes } from "./cover-art";

// Native SVG has no CSS variables. Supply the same palette that Chrome
// resolved for the desktop cover. The paths themselves come from DeckCover.
interface CoverBackgroundProps {
  /** Cover illustration and styling for this deck. */
  art: DeckArt;
  /** Horizontal extent available for layout. */
  width: number;
  /** Use the larger presentation. */
  large: boolean;
  /** Render artwork using the printed style. */
  printed: boolean;
  /** Use the paper texture behind the artwork. */
  paper: boolean;
  /** Whether the viewport is wider than it is tall. */
  landscape?: boolean;
}

export function CoverBackground({
  art,
  width,
  large,
  printed,
  paper,
  landscape = false,
}: CoverBackgroundProps) {
  const { cover, ridge, deep, horizon } = palette[art.tone];
  const iconOnly = !large && printed;
  const pattern = ["grid", "ruled", "dots"].includes(art.scene);
  const spacing = Math.max(5, width / 10);
  const variants = scenes[art.scene];
  const scene = large
    ? printed
      ? variants.printed
      : variants.large
    : printed
      ? variants.smallPrinted
      : variants.small;
  const viewBox = landscape && !paper ? "0 18 90 62" : "0 0 90 110";
  const xml = scene
    .replaceAll("var(--cover)", cover)
    .replaceAll("var(--deep)", deep)
    .replaceAll("var(--ridge)", ridge)
    .replaceAll("var(--horizon)", horizon);
  const stops = iconOnly
    ? ([
        [0, cover],
        [1, ridge],
      ] as const)
    : paper
      ? ([
          [0, cover],
          [0.63, ridge],
          [1, deep],
        ] as const)
      : printed
        ? ([
            [0, deep],
            [0.39, ridge],
            [0.61, cover],
            [0.74, horizon],
          ] as const)
        : ([
            [0, ridge],
            [0.22, cover],
            [0.49, horizon],
            [1, cover],
          ] as const);
  return (
    <>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient
            id="sky"
            x1={paper ? "0%" : "40%"}
            y1="0%"
            x2={paper ? "100%" : "60%"}
            y2="100%"
          >
            {stops.map(([offset, value]) => (
              <Stop key={offset} offset={offset} stopColor={value} />
            ))}
          </LinearGradient>
          <RadialGradient
            id="glow"
            cx={paper ? "20%" : "45%"}
            cy={paper ? "0%" : "54%"}
            rx="80%"
            ry={paper ? "67%" : "42%"}
          >
            <Stop
              offset={0}
              stopColor={paper ? horizon : "#fff9df"}
              stopOpacity={paper ? 0.18 : 0.46}
            />
            <Stop offset={1} stopColor={paper ? horizon : "#fff9df"} stopOpacity={0} />
          </RadialGradient>
          {pattern && (
            <Pattern id="rule" patternUnits="userSpaceOnUse" width={spacing} height={spacing}>
              {art.scene === "dots" ? (
                <Circle
                  cx={spacing / 2}
                  cy={spacing / 2}
                  r={Math.max(0.7, width * 0.008)}
                  fill="#fff3d7"
                />
              ) : (
                <Path
                  d={"M0 .5H" + spacing + (art.scene === "grid" ? "M.5 0V" + spacing : "")}
                  stroke="#fff3d7"
                />
              )}
            </Pattern>
          )}
        </Defs>
        <Rect width="100%" height="100%" fill="url(#sky)" />
        {!iconOnly && (paper || !printed) && <Rect width="100%" height="100%" fill="url(#glow)" />}
        {pattern && !iconOnly && (
          <Rect
            width="100%"
            height="100%"
            fill="url(#rule)"
            opacity={(art.scene === "dots" ? 0.65 : 0.24) * (printed ? 0.5 : 1)}
          />
        )}
      </Svg>
      {!!scene && (
        <View style={StyleSheet.absoluteFill}>
          <CoverVector
            width="100%"
            height="100%"
            xml={
              '<svg viewBox="' +
              viewBox +
              '" preserveAspectRatio="xMidYMid slice" fill="none">' +
              xml +
              "</svg>"
            }
          />
        </View>
      )}
    </>
  );
}
