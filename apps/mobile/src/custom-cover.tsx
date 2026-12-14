import type { DeckArt } from "@orbit/contracts";
import { Text, View } from "react-native";
import { Circle, G, Path } from "react-native-svg";
import { SymbolView } from "expo-symbols";
import { symbols } from "./cover-art";

// Compact native silhouettes use the same scene identifiers as the editor.
// The card is only 30 points wide in a deck list, so favor bold outlines.
const patterns = {
  plain: "",
  grid: "M15 0v110M30 0v110M45 0v110M60 0v110M75 0v110M0 15h90M0 30h90M0 45h90M0 60h90M0 75h90M0 90h90",
  ruled: "M0 16h90M0 32h90M0 48h90M0 64h90M0 80h90M0 96h90",
  dots: "M15 0v110M35 0v110M55 0v110M75 0v110",
  contours: "M-5 42Q18 -12 63 3T77 79T1 79T64 17T65 68T14 76T54 29T45 63T36 43",
  pulse: "M0 54H21L30 38L40 79L53 22L65 53H90",
  helix:
    "M25 0C25 34 65 18 65 55S25 78 25 110M65 0C65 34 25 18 25 55S65 78 65 110M27 10h36M33 20h24M32 40h26M25 55h40M32 70h26M33 90h24M27 100h36",
  bonds:
    "M0 19L21 8L42 19V43L21 55L0 43ZM42 43L63 31L84 43V67L63 79L42 67ZM0 67L21 55L42 67V91L21 103L0 91Z",
  circuit: "M0 23H31L51 43V75L68 92H90M0 44H21L35 58V110M70 0V43L87 60H90M14 110V77L0 63",
  orbits: "M0 56a45 32 -25 1 0 90 0a45 32 -25 1 0-90 0M14 57a31 38 28 1 0 62 0a31 38 28 1 0-62 0",
} as const;
const ridges = {
  peaks: "M0 65 14 49 25 59 38 39 53 61 64 54 90 70",
  hills: "M0 62Q18 51 36 65T90 57",
  city: "M0 68H9V45H24V61H30V29H43V56H51V40H61V67H72V50H84V62H90",
  waves: "M0 59Q10 47 22 59T44 59T66 59T90 59",
  forest: "M0 68L12 38L24 68H30L42 48L49 62L66 26L82 65H90",
} as const;

export function CoverScene({ scene, ink }: { scene: DeckArt["scene"]; ink: string }) {
  if (Object.hasOwn(ridges, scene))
    return (
      <G>
        <Circle cx="60" cy="35" r="13" fill="#fff4d6" />
        <Path d={ridges[scene as keyof typeof ridges] + "V110H0Z"} fill={ink} opacity=".75" />
        <Path d="M0 76Q18 61 44 76T90 70V110H0Z" fill={ink} />
      </G>
    );
  if (!Object.hasOwn(patterns, scene) || scene === "plain") return null;
  const dots = scene === "dots";
  return (
    <Path
      d={patterns[scene as keyof typeof patterns]}
      stroke={ink}
      opacity=".42"
      strokeWidth={dots ? 4 : 2}
      strokeLinecap="round"
      strokeDasharray={dots ? [1, 17] : undefined}
    />
  );
}

export function CoverPrint({ name, width, art }: { name: string; width: number; art: DeckArt }) {
  const symbol = Object.hasOwn(symbols, art.symbol) && symbols[art.symbol];
  const title = width >= 52 && art.lettering !== "hidden";
  if (!symbol && !title) return null;
  return (
    <View
      style={{
        position: "absolute",
        inset: 0,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        backgroundColor: "#030b213d",
        paddingHorizontal: 3,
      }}
    >
      {symbol && (
        <SymbolView
          name={symbol}
          size={width * (title ? 0.34 : 0.5)}
          tintColor="white"
          weight="semibold"
        />
      )}
      {title && (
        <Text
          numberOfLines={2}
          allowFontScaling={false}
          style={{
            textAlign: "center",
            color: "white",
            fontSize: width * 0.15,
            fontWeight: "700",
            fontFamily:
              art.lettering === "mono"
                ? "Menlo"
                : art.lettering === "serif"
                  ? "Georgia"
                  : undefined,
          }}
        >
          {name.split("::").at(-1)}
        </Text>
      )}
    </View>
  );
}
