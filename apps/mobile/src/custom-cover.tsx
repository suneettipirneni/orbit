import { deckLeaf, resolveDeckArt, type DeckArt } from "@orbit/contracts";
import { Image, Text, View, type ColorValue, type TextStyle } from "react-native";
import { CoverVector } from "./cover-vector";
import { icons, palette, scenes } from "./cover-art";
import { CoverBackground } from "./cover-background";
import { compactCoverTone } from "./cover-art";

// Metro must see literal asset paths. Each reused front plate replaces the
// two SVG trees in small list marks. Custom art and large covers stay live.
const plates = {
  teal: require("../assets/deck-marks/teal.png"),
  iris: require("../assets/deck-marks/iris.png"),
  berry: require("../assets/deck-marks/berry.png"),
  rose: require("../assets/deck-marks/rose.png"),
  amber: require("../assets/deck-marks/amber.png"),
  lagoon: require("../assets/deck-marks/lagoon.png"),
  indigo: require("../assets/deck-marks/indigo.png"),
  lime: require("../assets/deck-marks/lime.png"),
  gold: require("../assets/deck-marks/gold.png"),
  midnight: require("../assets/deck-marks/midnight.png"),
} satisfies Record<DeckArt["tone"], number>;

interface CoverIconProps {
  /** Symbol or setting key to look up. */
  name: keyof typeof icons;
  /** Size used to lay out this cover icon. */
  size: number;
  /** Color applied to the foreground. */
  tint: ColorValue;
  /** Stroke weight used to draw the cover icon. */
  weight?: number;
}

export function CoverIcon({ name, size, tint, weight = 1.8 }: CoverIconProps) {
  return (
    <CoverVector
      width={size}
      height={size}
      color={tint}
      xml={
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
        weight +
        '" stroke-linecap="round" stroke-linejoin="round">' +
        icons[name] +
        "</svg>"
      }
    />
  );
}

export function letteringStyle(style: DeckArt["lettering"]): TextStyle {
  if (style === "serif") return { fontFamily: "Georgia" };
  if (style === "mono") return { fontFamily: "Menlo" };
  return { fontWeight: "600", letterSpacing: -0.4 };
}

export const fannedWidth = (width: number) => width * 1.22;

// Mac uses a 90 × 110 front plate. The wizard samples crop that plate
// square, while list rows use the simplified small variant from the same SVG.
interface CoverProps {
  /** Name identifying this cover. */
  name: string;
  /** Horizontal extent available for layout. */
  width?: number;
  /** Cover illustration and styling for this deck. */
  art?: DeckArt;
  /** Representative example shown before applying the change. */
  sample?: boolean;
}

export function Cover({
  name,
  width = 36,
  art = resolveDeckArt(name),
  sample = false,
}: CoverProps) {
  const { ridge, back } = palette[art.tone];
  const plate = compactCoverTone(art, width, sample);
  const large = sample || width >= 52;
  const title = large && art.lettering !== "hidden" ? deckLeaf(name).trim() : undefined;
  const printed = art.symbol !== "none" || !!title;
  const { paper, motif } = scenes[art.scene];
  const height = sample ? width : (width * 11) / 9;
  const shape = { width, height, borderRadius: sample ? 8 : width * 0.09 };
  const fontSize =
    width * (title && title.length > 11 ? 0.105 : art.lettering === "mono" ? 0.11 : 0.13);
  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={{
        width: sample ? width : fannedWidth(width),
        height: sample ? width : height * 1.12,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {!sample && width > 19 && (
        <View
          style={[
            shape,
            {
              position: "absolute",
              backgroundColor: ridge,
              transform: [
                { rotate: "-8deg" },
                { translateX: -width * 0.08 },
                { translateY: -height * 0.01 },
              ],
            },
          ]}
        />
      )}
      {!sample && (
        <View
          style={[
            shape,
            {
              position: "absolute",
              backgroundColor: back,
              transform: [
                { rotate: "-3deg" },
                { translateX: -width * 0.04 },
                { translateY: -height * 0.01 },
              ],
            },
          ]}
        />
      )}
      <View
        style={[
          shape,
          !sample && {
            transform: [{ rotate: "3deg" }],
            boxShadow: large ? "-3px 4px 8px #0003" : "0 1px 3px #0002",
          },
          { overflow: "hidden" },
        ]}
      >
        {plate ? (
          <Image source={plates[plate]} style={{ width, height }} accessible={false} />
        ) : (
          <CoverBackground {...{ art, width, large, printed, paper }} />
        )}
        {printed && (
          <View
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              paddingHorizontal: width * 0.1,
              top: large && paper ? height * 0.06 : 0,
              bottom: !large ? 0 : height * (motif ? 0.28 : paper ? 0.06 : 0.33),
              alignItems: "center",
              justifyContent: "center",
              gap: width * 0.06,
            }}
          >
            {art.symbol !== "none" && (
              <CoverIcon
                name={art.symbol}
                size={width * (title ? 0.25 : large ? 0.38 : 0.66)}
                tint="#fff3d7"
                weight={large ? 1.7 : 2.6}
              />
            )}
            {!!title && (
              <Text
                numberOfLines={2}
                allowFontScaling={false}
                style={[
                  letteringStyle(art.lettering),
                  { textAlign: "center", color: "#fff3d7", fontSize, lineHeight: fontSize * 1.1 },
                ]}
              >
                {title}
              </Text>
            )}
          </View>
        )}
        <View style={[shape, { position: "absolute", borderWidth: 1, borderColor: "#ffffff38" }]} />
      </View>
    </View>
  );
}
