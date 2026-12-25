import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { grades, sum, type Library, type Day } from "./collection";
import { padContentWidth } from "./layout";
import { Outlook } from "./outlook";
import { Ring, StudyMetric, duration } from "./study-charts";
import { CardHeader, Page, Week, ratingMarks, s } from "./ui";
import { StudyQueue } from "./worklist";

interface RatingsProps {
  /** Study days included in this view. */
  days: Day[];
  /** Study day represented by the entry. */
  day?: Day;
}

export function Ratings({ days, day }: RatingsProps) {
  const { fontScale, width } = useWindowDimensions();

  const entries = grades.map((grade, index) => ({
    x: grade,
    y: day ? day.ratings[index] : sum(days.map((d) => d.ratings[index])),
    color: ratingMarks[index],
  }));
  const total = sum(entries.map((entry) => entry.y));
  const inline = width >= 390 && width < 750 && fontScale <= 1.1 && total < 10000;
  return (
    <View style={[s.panel, s.pad, { flexGrow: 1 }]}>
      <CardHeader title="Answer ratings">
        <Text style={s.caption}>
          {day
            ? new Date(day.date).toLocaleDateString("en", { month: "short", day: "numeric" })
            : "Last 7 days"}
        </Text>
      </CardHeader>
      <View
        style={{
          flexGrow: 1,
          gap: 18,
          flexDirection: inline ? "row" : "column",
          flexWrap: inline ? "wrap" : "nowrap",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        {total > 0 ? (
          <View
            style={{ alignItems: "center", justifyContent: "center", flexGrow: inline ? 0 : 1 }}
            accessible
            accessibilityLabel={total + (total === 1 ? " answer" : " answers")}
          >
            <Ring
              data={entries}
              value={total.toLocaleString()}
              label={total === 1 ? "answer" : "answers"}
              size={inline ? 112 : 132}
            />
          </View>
        ) : (
          <Text style={s.sub}>
            {day ? "No answers on this day." : "Rate a card during study to see the breakdown."}
          </Text>
        )}
        {total > 0 && (
          // Keep the legend's intrinsic width so it wraps below the ring before labels break.
          <View style={{ gap: 12, ...(inline ? { flexGrow: 1 } : { width: "100%" }) }}>
            {entries.map(({ x, y, color: tint }) => (
              <View key={x} accessible style={[s.row, { gap: 7, flexWrap: "wrap" }]}>
                <View style={[s.row, { gap: 7, flexGrow: 1 }]}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tint }} />
                  <Text style={[s.body, { textTransform: "capitalize" }]}>{x}</Text>
                </View>
                <View style={[s.row, { gap: 7, flexWrap: "wrap", maxWidth: "100%" }]}>
                  <Text style={[s.label, { fontVariant: ["tabular-nums"] }]}>
                    {y.toLocaleString()}
                  </Text>
                  <Text
                    style={[
                      s.sub,
                      { minWidth: 42, textAlign: "right", fontVariant: ["tabular-nums"] },
                    ]}
                  >
                    {Math.round((y / total) * 100) + "%"}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

interface StatisticsBodyProps {
  /** Snapshot used to render the statistics body. */
  data: Library;
  /** Estimated workload for upcoming study days. */
  forecast?: boolean;
  /** Non-blocking issue to show alongside the result. */
  warning?: ReactNode;
}

export function StatisticsBody({ data, forecast, warning }: StatisticsBodyProps) {
  const { fontScale } = useWindowDimensions();

  const [width, measure] = useState(0);
  const [selected, select] = useState<number>();
  const columns = width >= 710 && fontScale <= 1.15;
  // Use the chart column boundary for the summary metrics above it.
  const plotWidth = columns ? (width - 20) * 0.56 : undefined;
  // Let long values and Dynamic Type move a tile onto its own row.
  const tile = {
    minWidth: fontScale > 1.15 ? "100%" : 145,
    maxWidth: "100%",
    flexGrow: 1,
    flexShrink: 1,
  } as const;
  const days = data.days;
  const day = days.find((d) => d.date === selected);
  const counts = days.map((d) => sum(d.ratings));
  const time = days.map((d) => d.seconds);
  const active = counts.filter((n) => n > 0).length;
  const answers = day ? sum(day.ratings) : sum(counts);
  const seconds = day ? day.seconds : sum(time);
  return (
    <Page maxWidth={padContentWidth}>
      {warning}
      <View style={{ gap: 12 }}>
        <CardHeader title="Last 7 days">
          <Week days={days} />
        </CardHeader>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: columns ? 20 : 12 }}>
          <View style={[s.panel, s.pad, plotWidth ? { width: plotWidth } : tile]}>
            <StudyMetric values={counts} />
          </View>
          <View style={[s.panel, s.pad, tile]}>
            <StudyMetric values={time} time />
          </View>
        </View>
      </View>
      <View
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        style={{ flexDirection: columns ? "row" : "column", gap: 20 }}
      >
        <View style={{ width: plotWidth }}>
          <Outlook data={data} activity={!forecast} onActivityDay={select}>
            <View style={s.line} />
            <View style={[s.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
              {[
                ["Active days", active + " of " + days.length],
                [
                  day ? "Time this day" : "Per active day",
                  day ? duration(seconds) : active ? duration(Math.round(seconds / active)) : "—",
                ],
                ["Per answer", answers ? duration(Math.round(seconds / answers)) : "—"],
              ].map(([label, value]) => (
                <View accessible key={label} style={{ gap: 5 }}>
                  <Text style={s.caption}>{label}</Text>
                  <Text style={s.heading}>{value}</Text>
                </View>
              ))}
            </View>
          </Outlook>
        </View>
        <View style={plotWidth ? { width: width - 20 - plotWidth } : undefined}>
          <Ratings days={days} day={day} />
        </View>
      </View>
      <StudyQueue
        decks={data.decks}
        open={(id) => router.navigate({ pathname: "/deck", params: { id } })}
      />
    </Page>
  );
}
