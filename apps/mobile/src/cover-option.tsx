import { type DeckArt } from "@orbit/contracts";
import { Text, View, StyleSheet } from "react-native";
import { Svg, Defs, LinearGradient, Stop, Circle } from "react-native-svg";
import { palette } from "./cover-art";
import { Cover, CoverIcon, letteringStyle } from "./custom-cover";
import { color } from "./ui";

interface CoverOptionProps {
  /** Human-readable text identifying this control. */
  label: string;
  /** Field to display or modify. */
  field: keyof DeckArt;
  /** Cover illustration and styling for this deck. */
  art: DeckArt;
  /** Whether this view currently owns interaction. */
  active: boolean;
  /** Name identifying this cover option. */
  name: string;
}

export function CoverOption({ label, field, art, active, name }: CoverOptionProps) {
  const caption = (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      style={{
        fontSize: 12,
        textTransform: "capitalize",
        color: active ? color.text : color.muted,
        fontWeight: active ? "600" : "400",
      }}
    >
      {label}
    </Text>
  );
  const frame = [styles.frame, active && styles.selected];
  switch (field) {
    case "scene":
      return (
        <>
          <View style={[frame, { width: 42, height: 42 }]}>
            <Cover
              sample
              width={32}
              name=""
              art={{ ...art, symbol: "none", lettering: "hidden" }}
            />
          </View>
          {caption}
        </>
      );
    case "tone": {
      const { cover, horizon } = palette[art.tone];
      return (
        <>
          <View style={[styles.ring, { borderColor: active ? color.text : "transparent" }]}>
            <Svg width={40} height={40}>
              <Defs>
                <LinearGradient id="tone" x1="25%" y1="0%" x2="75%" y2="100%">
                  <Stop offset="0" stopColor={horizon} />
                  <Stop offset={0.8} stopColor={cover} />
                </LinearGradient>
              </Defs>
              <Circle cx={20} cy={20} r={20} fill="url(#tone)" stroke="#ffffff42" />
            </Svg>
            {active && (
              <View style={{ position: "absolute" }}>
                <CoverIcon name="check" size={20} tint="white" weight={3} />
              </View>
            )}
          </View>
          {caption}
        </>
      );
    }
    case "symbol":
      return (
        <View style={[frame, { width: 36, height: 36, borderRadius: 9 }]}>
          <CoverIcon name={art.symbol} size={21} tint={color.text} />
        </View>
      );
    case "lettering":
      return (
        <View style={[frame, { width: "94%", height: 80, padding: 6, gap: 6 }]}>
          {art.lettering === "hidden" ? (
            <CoverIcon name="none" size={20} tint={color.text} />
          ) : (
            <Text
              numberOfLines={1}
              style={[{ color: color.text, fontSize: 18 }, letteringStyle(art.lettering)]}
            >
              {name}
            </Text>
          )}
          {caption}
        </View>
      );
  }
}
const styles = StyleSheet.create({
  frame: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: color.surface,
  },
  selected: { borderColor: color.accent, backgroundColor: color.selected },
  ring: {
    alignItems: "center",
    justifyContent: "center",
    height: 50,
    width: 50,
    borderWidth: 2,
    borderRadius: 25,
  },
});
