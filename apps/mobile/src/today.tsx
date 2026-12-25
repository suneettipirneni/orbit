import { router } from "expo-router";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { sum, type Library } from "./collection";
import { Ring, StudyMetric } from "./study-charts";
import { color, Icon, Legend, names, phaseMarks, s, Week } from "./ui";

interface TodayProps {
  /** Snapshot used to render the today. */
  data: Library;
  /** Whether the nested content is visible. */
  expanded?: boolean;
}

export function Today({ data, expanded }: TodayProps) {
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale > 1.35 || width < 365;
  // The scheduler already includes each root's descendants. Show the mix
  // of available cards, without assuming a daily goal or counting repeats.
  const counts = [0, 0, 0];
  for (const deck of data.decks) {
    counts[0] += deck.newCount;
    counts[1] += deck.learnCount;
    counts[2] += deck.reviewCount;
  }
  const total = sum(counts);
  const answers = data.days.map((day) => sum(day.ratings));
  const time = data.days.map((day) => day.seconds);
  return (
    <View style={[s.panel, s.pad, { flexGrow: 1, justifyContent: "space-between" }]}>
      <View style={s.between}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View statistics"
          hitSlop={11}
          onPress={() => router.navigate("/statistics")}
          style={({ pressed }) => [s.row, { gap: 5, opacity: pressed ? 0.55 : 1 }]}
        >
          <Text style={s.heading}>{expanded ? "Study progress" : "Today"}</Text>
          <Icon name="chevron.right" tint={color.muted} size={13} />
        </Pressable>
        <Week days={data.days} />
      </View>
      {/* A tab resized offscreen can retain the old native chart frames. */}
      <View
        key={stacked ? "stacked" : "inline"}
        style={[s.row, { gap: 20 }, stacked && { flexDirection: "column", alignItems: "stretch" }]}
      >
        <View accessible accessibilityLabel={total + " available"} style={{ alignItems: "center" }}>
          <Ring
            size={expanded ? 126 : 116}
            value={total.toLocaleString()}
            label="available"
            data={names.map((x, i) => ({ x, y: counts[i], color: phaseMarks[i] }))}
          />
        </View>
        <View style={{ gap: 10, flex: stacked ? undefined : 1 }}>
          <StudyMetric values={answers} today />
          <View style={s.line} />
          <StudyMetric values={time} today time />
        </View>
      </View>
      {total ? <Legend counts={counts} hideEmpty /> : <Text style={s.sub}>No cards due</Text>}
    </View>
  );
}
