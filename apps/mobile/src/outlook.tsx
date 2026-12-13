import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Chart, Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { type Library, grades, sum } from "./collection";
import { Dot, color, gradeColors, s } from "./ui";

function week(data: Library, history: boolean) {
  const today = data.days.at(-1)?.date ?? Date.now();
  return data.days.map((day, index) => {
    const date = new Date(history ? day.date : today);
    if (!history) date.setDate(date.getDate() + index);
    const counts = history ? day.ratings : [data.forecast[index] ?? 0];
    return {
      date,
      isToday: date.getTime() === today,
      counts,
      total: sum(counts),
    };
  });
}

function amount(count: number, history: boolean) {
  return history ? count + (count === 1 ? " answer" : " answers") : count + " due";
}

export function Outlook({
  data,
  activity = false,
  expanded = false,
  onActivityDay,
  children,
}: {
  data: Library;
  children?: ReactNode;
  activity?: boolean;
  expanded?: boolean;
  onActivityDay?: (date?: number) => void;
}) {
  const [mode, setMode] = useState(activity ? 1 : 0);
  const [selected, select] = useState<number>();
  const history = mode === 1;
  const days = week(data, history);
  const day = days.find((item) => item.date.getTime() === selected);
  const total = sum(days.map((item) => item.total));
  const peak = Math.max(0, ...days.map((item) => item.total));
  const height = activity ? 156 : expanded ? 138 : 100;
  const ratings =
    day?.counts ?? grades.map((_, i) => sum(data.days.map((item) => item.ratings[i])));
  const marks = days.flatMap((item) =>
    item.counts.map((y, i) => ({
      // A shared category stacks the four rating marks in a single day.
      x: item.date.toDateString(),
      y,
      color: day && day !== item ? color.raised : history ? gradeColors[i] : color.blue,
    })),
  );
  return (
    <View style={[s.panel, s.pad, { flexGrow: 1 }]}>
      <View style={s.between}>
        <View style={{ gap: 4 }}>
          <Text maxFontSizeMultiplier={2} accessibilityRole="header" style={s.heading}>
            {history ? "Review activity" : "Upcoming reviews"}
          </Text>
          <Text maxFontSizeMultiplier={2} style={s.caption}>
            {day
              ? day.date.toLocaleDateString("en", { month: "short", day: "numeric" }) +
                " · " +
                amount(day.total, history)
              : total
                ? amount(total, history) + (history ? " · Last 7 days" : " · Next 7 days")
                : history
                  ? "No reviews in the last 7 days"
                  : "None due in the next 7 days"}
          </Text>
        </View>
        <Host style={{ width: 158, height: 36 }}>
          <Picker
            selection={mode}
            onSelectionChange={(value) => {
              select(undefined);
              onActivityDay?.(undefined);
              setMode(value);
            }}
            modifiers={[pickerStyle("segmented")]}
          >
            <Option modifiers={[tag(0)]}>Forecast</Option>
            <Option modifiers={[tag(1)]}>Activity</Option>
          </Picker>
        </Host>
      </View>
      <View style={{ flexGrow: 1, justifyContent: "center" }}>
        {peak > 0 && (
          <Host style={{ height, width: "100%" }} pointerEvents="none" aria-hidden>
            <Chart
              type="bar"
              data={marks}
              showGrid={false}
              animate={false}
              barStyle={{ cornerRadius: 5, width: expanded ? 28 : 20 }}
              referenceLines={[0, peak / 2, peak].map((y) => ({
                x: String(y),
                y,
                color: color.line,
              }))}
              ruleStyle={{ lineWidth: 0.5, dashArray: [3, 3] }}
            />
          </Host>
        )}
        <View style={{ flexDirection: "row", marginTop: peak ? -height : 0 }}>
          {days.map((item) => {
            const { date, isToday } = item;
            const tint = day === item || isToday ? color.blue : color.muted;
            return (
              <Pressable
                key={date.getTime()}
                accessibilityRole="button"
                accessibilityState={{ selected: day === item }}
                accessibilityLabel={
                  date.toLocaleDateString("en", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  }) +
                  ", " +
                  amount(item.total, history)
                }
                accessibilityHint={day === item ? "Show week totals" : "Show day totals"}
                onPress={() => {
                  const focus = day === item ? undefined : date.getTime();
                  select(focus);
                  if (history) onActivityDay?.(focus);
                }}
                style={({ pressed }) => ({
                  flex: 1,
                  alignItems: "center",
                  gap: 3,
                  paddingTop: peak ? height + 8 : 8,
                  paddingBottom: 8,
                  borderRadius: 12,
                  opacity: pressed ? 0.55 : 1,
                })}
              >
                {peak > 0 && (
                  <Text
                    style={[
                      s.label,
                      { fontSize: expanded ? 17 : 15, fontVariant: ["tabular-nums"] },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1.4}
                  >
                    {item.total}
                  </Text>
                )}
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  maxFontSizeMultiplier={1.3}
                  style={[s.caption, { color: tint }]}
                >
                  {isToday ? "Today" : date.toLocaleDateString("en", { weekday: "short" })}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  maxFontSizeMultiplier={1.3}
                  style={[s.caption, { color: tint, fontSize: expanded ? 14 : 12 }]}
                >
                  {date.toLocaleDateString("en", { month: "short", day: "numeric" })}
                </Text>
                <Dot
                  tint={
                    day === item || (!day && !peak && isToday)
                      ? color.blue
                      : !peak
                        ? color.line
                        : "transparent"
                  }
                />
              </Pressable>
            );
          })}
        </View>
      </View>
      {history && children}
      {history && peak > 0 && !activity && (
        <View style={[s.row, { flexWrap: "wrap", columnGap: 16, rowGap: 6 }]}>
          {grades.map((grade, i) => (
            <View key={grade} style={[s.row, { gap: 5 }]}>
              <Dot tint={gradeColors[i]} />
              <Text style={s.caption}>
                {ratings[i]} {grade}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
