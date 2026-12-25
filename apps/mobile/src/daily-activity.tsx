import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Circle, Svg } from "react-native-svg";
import { grades, sum, type Day } from "./collection";
import { duration, Ring } from "./study-charts";
import { color, Dot, ratingMarks, Icon, s } from "./ui";

// The small rings use the same answer mix as the selected day. Empty days
// have a neutral track. No target is inferred from the number of reviews.
interface DayMarkProps {
  /** Study day represented by the entry. */
  day: Day;
  /** Whether this item belongs to the current selection. */
  selected: boolean;
}

export function DayMark({ day, selected }: DayMarkProps) {
  const total = sum(day.ratings);
  const length = 2 * Math.PI * 14;
  return (
    <View
      style={{ alignItems: "center", justifyContent: "center", width: 34, height: 34 }}
      aria-hidden
    >
      <Svg width={34} height={34} style={{ position: "absolute" }}>
        <Circle cx={17} cy={17} r={14} strokeWidth={2.5} stroke={color.raised} fill="none" />
        {day.ratings.map((count, index) => {
          if (!count) return null;
          const fraction = count / total;
          const offset = sum(day.ratings.slice(0, index)) / total;
          return (
            <Circle
              key={grades[index]}
              cx={17}
              cy={17}
              r={14}
              strokeWidth={2.5}
              fill="none"
              stroke={ratingMarks[index]}
              strokeDasharray={[length * fraction, length]}
              transform={`rotate(${360 * offset - 90} 17 17)`}
            />
          );
        })}
      </Svg>
      <View
        style={{
          width: 21,
          height: 21,
          borderRadius: 11,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: selected ? color.action : "transparent",
        }}
      >
        <Text
          maxFontSizeMultiplier={1.12}
          style={[
            s.caption,
            { fontSize: 12, fontWeight: "600", color: selected ? color.actionInk : color.text },
          ]}
        >
          {new Date(day.date).getDate()}
        </Text>
      </View>
    </View>
  );
}

interface DailyActivityProps {
  /** Study days included in this view. */
  days: Day[];
}

export function DailyActivity({ days }: DailyActivityProps) {
  const [selection, select] = useState<number>();
  const { width, fontScale } = useWindowDimensions();
  const current = days.at(-1);
  const day = days.find((d) => d.date === selection) ?? current;
  if (!day) return null;
  const answers = sum(day.ratings);
  const date = new Date(day.date).toLocaleDateString("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const stacked = fontScale > 1.35 || width < 360;
  return (
    <View style={[s.panel, s.pad, { gap: 16 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="View statistics"
        hitSlop={9}
        onPress={() => router.navigate("/statistics")}
        style={({ pressed }) => [s.between, { opacity: pressed ? 0.55 : 1 }]}
      >
        <View style={[s.row, { gap: 5 }]}>
          <Text style={s.heading}>Activity</Text>
          <Icon name="chevron.right" tint={color.muted} size={14} />
        </View>
        <Text style={s.sub}>{date}</Text>
      </Pressable>
      <View style={{ flexDirection: "row", marginHorizontal: -6 }}>
        {days.map((item) => {
          const selected = day === item;
          const stamp = new Date(item.date);
          return (
            <Pressable
              key={item.date}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={
                stamp.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" }) +
                ", " +
                sum(item.ratings) +
                " answers"
              }
              onPress={() => select(item === current ? undefined : item.date)}
              style={({ pressed }) => ({
                flex: 1,
                alignItems: "center",
                gap: 4,
                opacity: pressed ? 0.55 : 1,
              })}
            >
              <Text
                maxFontSizeMultiplier={1.4}
                style={[
                  s.caption,
                  {
                    color: selected ? color.text : color.muted,
                    fontWeight: selected ? "700" : "500",
                  },
                ]}
              >
                {stamp.toLocaleDateString("en", { weekday: "narrow" })}
              </Text>
              <DayMark day={item} selected={selected} />
            </Pressable>
          );
        })}
      </View>
      <View style={s.line} />
      <View
        style={[
          s.row,
          { gap: 32 },
          stacked && { flexDirection: "column", alignItems: "flex-start", gap: 12 },
        ]}
      >
        <View accessible accessibilityLabel={answers + " answers on " + date}>
          <Ring
            size={132}
            value={answers.toLocaleString()}
            label={answers === 1 ? "answer" : "answers"}
            data={grades.map((x, i) => ({ x, y: day.ratings[i], color: ratingMarks[i] }))}
          />
        </View>
        <View style={{ gap: 12, flexShrink: 1 }}>
          <View accessible>
            <View style={[s.row, { gap: 5 }]}>
              <Icon name="clock.fill" size={16} tint={ratingMarks[2]} />
              <Text style={[s.label, { fontSize: 14, color: color.muted }]}>Study time</Text>
            </View>
            <Text style={[s.value, { fontSize: 26 }]}>{duration(day.seconds)}</Text>
          </View>
          <View accessible>
            <View style={[s.row, { gap: 5 }]}>
              <Icon name="timer" size={16} tint={ratingMarks[3]} />
              <Text style={[s.label, { fontSize: 14, color: color.muted }]}>Per answer</Text>
            </View>
            <Text style={[s.value, { fontSize: 26 }]}>
              {answers ? duration(Math.round(day.seconds / answers)) : "—"}
            </Text>
          </View>
        </View>
      </View>
      <View style={[s.between, { justifyContent: "space-around" }]}>
        {grades.map((name, i) => (
          <View key={name} accessible style={[s.row, { gap: 4 }]}>
            <Dot tint={ratingMarks[i]} />
            <Text maxFontSizeMultiplier={1.6} style={[s.caption, { textTransform: "capitalize" }]}>
              {name}{" "}
              <Text style={{ color: color.text, fontWeight: "600" }}>
                {day.ratings[i].toLocaleString()}
              </Text>
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
