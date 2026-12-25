import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { ClipPath, Defs, G, Rect, Svg } from "react-native-svg";
import { setPreference, usePreference } from "./preferences";
import { color, Icon, s } from "./ui";

const choices = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["auto", "System"],
] as const;

export function AppearancePicker() {
  const appearance = usePreference("appearance");
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > 1.4;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Appearance"
      style={[s.row, { padding: 14, flexWrap: "wrap" }]}
    >
      {choices.map(([mode, label]) => {
        const selected = appearance === mode;
        return (
          <Pressable
            key={mode}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: selected }}
            onPress={() => setPreference("appearance", mode)}
            style={({ pressed }) => ({
              flexGrow: 1,
              flexBasis: stacked ? "100%" : 0,
              flexDirection: stacked ? "row" : "column",
              alignItems: "center",
              gap: 6,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <View
              style={{
                width: "100%",
                maxWidth: stacked ? 82 : 140,
                aspectRatio: 1.45,
                padding: 2,
                borderWidth: 2,
                borderRadius: 13,
                borderColor: selected ? color.accent : "transparent",
              }}
            >
              <Svg width="100%" height="100%" viewBox="0 0 100 68" aria-hidden>
                <Defs>
                  <ClipPath id="night">
                    <Rect x={mode === "auto" ? 50 : 0} width="100" height="68" />
                  </ClipPath>
                </Defs>
                {mode !== "dark" && <Sample dark={false} />}
                {mode !== "light" && <Sample dark />}
              </Svg>
              {selected && (
                <View
                  style={{
                    position: "absolute",
                    bottom: 5,
                    right: 5,
                    backgroundColor: color.action,
                    borderRadius: 12,
                    padding: 2,
                    borderColor: "white",
                    borderWidth: 1,
                  }}
                >
                  <Icon name="checkmark" size={10} tint="white" />
                </View>
              )}
            </View>
            <Text
              style={[s.caption, { flexShrink: 1, color: selected ? color.accent : color.text }]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Sample({ dark }: { dark: boolean }) {
  return (
    <G clipPath={dark ? "url(#night)" : undefined}>
      <Rect width="100" height="68" rx="10" fill={dark ? "#232e61" : "#c4d3ff"} />
      <Rect x="12" y="8" width="76" height="52" rx="7" fill={dark ? "#23242b" : "#ffffff"} />
      <Rect x="19" y="15" width="31" height="4" rx="2" fill={dark ? "#e6eaff" : "#445072"} />
      <Rect x="68" y="15" width="12" height="5" rx="2" fill="#416af4" />
      {[10, 14, 9, 19, 14, 24, 16, 21].map((height, i) => (
        <Rect
          key={i}
          x={19 + i * 8}
          y={52 - height}
          width="5"
          height={height}
          rx="1.5"
          fill={i === 3 ? "#ec72a7" : "#658ffc"}
        />
      ))}
    </G>
  );
}
