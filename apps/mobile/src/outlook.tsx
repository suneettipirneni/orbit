import { useValueAction, type ChangeProps } from "@orbit/react-hooks";
import { useState } from "react";
import { Text, View } from "react-native";
import { Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { type Library, sum } from "./collection";
import { color, gradeColors, s } from "./ui";

export function Switcher({
  labels,
  index,
  select,
  changeAction,
}: {
  labels: string[];
  index: number;
} & ChangeProps<number, "select">) {
  const { displayed, change } = useValueAction(index, changeAction);
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <Picker
        selection={displayed}
        onSelectionChange={select ?? change}
        modifiers={[pickerStyle("segmented")]}
      >
        {labels.map((label, i) => (
          <Option key={label} modifiers={[tag(i)]}>
            {label}
          </Option>
        ))}
      </Picker>
    </Host>
  );
}
export function Outlook({ data, activity = false }: { data: Library; activity?: boolean }) {
  const [mode, set] = useState(activity ? 1 : 0);
  const values = mode ? data.days.map((day) => day.ratings) : (data.forecast ?? []).map((n) => [n]);
  const peak = Math.max(0, ...values.map(sum));
  const count = sum(values.map(sum));
  const today = new Date(data.days.at(-1)?.date ?? 0);
  const height = activity ? 126 : 44;
  return (
    <View style={{ gap: activity ? 14 : 9 }}>
      <View style={s.line} />
      <View style={[s.between, { marginTop: 4 }]}>
        <View style={{ gap: 4 }}>
          <Text maxFontSizeMultiplier={2} accessibilityRole="header" style={s.label}>
            {mode ? "Review activity" : "Upcoming reviews"}
          </Text>
          <Text maxFontSizeMultiplier={2} style={s.caption}>
            {count} {mode ? (count === 1 ? "answer" : "answers") : "due"} in 7 days
          </Text>
        </View>
        <View style={{ width: 160 }}>
          <Switcher
            labels={["Forecast", "Activity"]}
            index={mode}
            changeAction={(next) => set(next)}
          />
        </View>
      </View>
      <View>
        {!peak && (
          <View style={[s.line, { position: "absolute", top: 28, left: "7%", right: "7%" }]} />
        )}
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          {values.map((parts, i) => {
            const d = new Date(today);
            d.setDate(d.getDate() + i - (mode ? 6 : 0));
            const current = i === (mode ? 6 : 0);
            const tint = current ? color.blue : color.muted;
            const label = current ? "Today" : d.toLocaleDateString("en", { weekday: "short" });
            return (
              <View
                key={i}
                accessible
                accessibilityLabel={
                  d.toLocaleDateString() + ", " + sum(parts) + (mode ? " answers" : " due")
                }
                style={{ flex: 1, alignItems: "center", gap: 5 }}
              >
                {peak > 0 ? (
                  <View
                    style={{
                      alignItems: "center",
                      justifyContent: "flex-end",
                      height: height + 26,
                      width: "100%",
                      gap: 5,
                    }}
                  >
                    {!!sum(parts) && (
                      <Text
                        maxFontSizeMultiplier={1.3}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={s.caption}
                      >
                        {sum(parts)}
                      </Text>
                    )}
                    <View
                      style={{
                        borderRadius: 5,
                        overflow: "hidden",
                        minHeight: 2,
                        width: 22,
                        backgroundColor: color.line,
                      }}
                    >
                      {parts.map((n, j) => (
                        <View
                          key={j}
                          style={{
                            height: (n / peak) * height,
                            backgroundColor: mode ? gradeColors[j] : color.action,
                          }}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                <Text
                  maxFontSizeMultiplier={1.3}
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  minimumFontScale={0.75}
                  style={[s.caption, { fontSize: 12, color: tint }]}
                >
                  {label}
                </Text>
                {!peak && (
                  <View style={{ height: 16, justifyContent: "center" }}>
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        borderWidth: 1,
                        borderColor: current ? color.blue : color.line,
                        backgroundColor: current ? color.blue : color.bg,
                      }}
                    />
                  </View>
                )}
                <Text
                  maxFontSizeMultiplier={1.3}
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  minimumFontScale={0.75}
                  style={[s.caption, { fontSize: 12, color: tint }]}
                >
                  {d.toLocaleDateString("en", { month: "short", day: "numeric" })}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}
