import { Chart, Host } from "@expo/ui/swift-ui";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { Text, View, useWindowDimensions, type ColorValue } from "react-native";
import { grades, sum, type Library, type Day } from "./collection";
import { padContentWidth } from "./layout";
import { Outlook } from "./outlook";
import { Ring } from "./study-charts";
import { CardHeader, color, Icon, Page, Week, gradeColors, s } from "./ui";
import { StudyQueue } from "./worklist";

function duration(seconds: number) {
  if (seconds < 60) return seconds + " sec";
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? minutes + " min"
    : Math.floor(minutes / 60) + " hr" + (minutes % 60 ? " " + (minutes % 60) + " min" : "");
}

function Metric({
  label,
  values,
  tint,
  time = false,
  width,
}: {
  label: string;
  values: number[];
  tint: ColorValue;
  time?: boolean;
  width?: number;
}) {
  const total = sum(values);
  const value = time ? duration(total) : total.toLocaleString();
  return (
    <View
      accessible
      accessibilityLabel={label + ", " + value}
      style={[{ gap: 10 }, width ? { width } : { flexGrow: 1, flexBasis: 150 }]}
    >
      <View style={[s.row, { gap: 6 }]}>
        <Icon name={time ? "clock.fill" : "checkmark.circle.fill"} size={16} tint={tint} />
        <Text style={[s.label, { flexShrink: 1, fontSize: 16, color: tint }]}>{label}</Text>
      </View>
      <View style={[s.between, { flexWrap: "wrap" }]}>
        <Text style={[s.value, { fontSize: 28 }]}>{value}</Text>
        {!!total && (
          <Host style={{ height: 38, width: 84 }} aria-hidden>
            <Chart
              type="bar"
              data={values.map((y, i) => ({ x: "day" + i, y, color: tint }))}
              showGrid={false}
              animate={false}
              barStyle={{ cornerRadius: 2.5, width: 7 }}
            />
          </Host>
        )}
      </View>
    </View>
  );
}

function Ratings({ days, day }: { days: Day[]; day?: Day }) {
  const entries = grades.map((grade, index) => ({
    x: grade,
    y: day ? day.ratings[index] : sum(days.map((d) => d.ratings[index])),
    color: gradeColors[index],
  }));
  const total = sum(entries.map((entry) => entry.y));
  return (
    <View style={[s.panel, s.pad, { flexGrow: 1 }]}>
      <CardHeader title="Answer ratings">
        <Text style={s.caption}>
          {day
            ? new Date(day.date).toLocaleDateString("en", { month: "short", day: "numeric" })
            : "Last 7 days"}
        </Text>
      </CardHeader>
      {total > 0 ? (
        <View
          style={{ alignItems: "center", justifyContent: "center", flexGrow: 1 }}
          accessible
          accessibilityLabel={total + (total === 1 ? " answer" : " answers")}
        >
          <Ring
            data={entries}
            value={total.toLocaleString()}
            label={total === 1 ? "answer" : "answers"}
            size={132}
          />
        </View>
      ) : (
        <Text style={s.sub}>
          {day ? "No answers on this day." : "Rate a card during study to see the breakdown."}
        </Text>
      )}
      {total > 0 &&
        entries.map(({ x, y, color: tint }) => (
          <View key={x} accessible style={s.row}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tint }} />
            <Text style={[s.body, { flex: 1, textTransform: "capitalize" }]}>{x}</Text>
            <Text style={[s.label, { fontVariant: ["tabular-nums"] }]}>{y.toLocaleString()}</Text>
            <Text
              style={[s.sub, { minWidth: 48, textAlign: "right", fontVariant: ["tabular-nums"] }]}
            >
              {Math.round((y / total) * 100) + "%"}
            </Text>
          </View>
        ))}
    </View>
  );
}

export function StatisticsBody({
  data,
  forecast,
  warning,
}: {
  data: Library;
  forecast?: boolean;
  warning?: ReactNode;
}) {
  const { fontScale } = useWindowDimensions();

  const [width, measure] = useState(0);
  const [selected, select] = useState<number>();
  const columns = width >= 710 && fontScale <= 1.15;
  // Use the chart column boundary for the summary metrics above it.
  const plotWidth = columns ? (width - 20) * 0.56 : undefined;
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
      <View style={[s.panel, s.pad]}>
        <CardHeader title="Last 7 days">
          <Week days={days} />
        </CardHeader>
        <View style={s.line} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20 }}>
          <Metric label="Answers" width={plotWidth} values={counts} tint={color.blue} />
          <Metric label="Study time" values={time} tint={color.violet} time />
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
