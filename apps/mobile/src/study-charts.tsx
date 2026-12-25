import { Chart, Host, type ChartDataPoint } from "@expo/ui/swift-ui";
import { Text, View } from "react-native";
import { sum } from "./collection";
import { s, Icon, color, phaseMarks } from "./ui";

interface RingProps {
  /** Snapshot used to render the ring. */
  data: ChartDataPoint[];
  /** Current value presented by the control. */
  value: string;
  /** Human-readable text identifying this control. */
  label: string;
  /** Size used to lay out this ring. */
  size: number;
}

export function Ring({ data, value, label, size }: RingProps) {
  const marks = data.filter((item) => item.y > 0);
  return (
    <View
      aria-hidden
      style={{ width: size, height: size, justifyContent: "center", alignItems: "center" }}
    >
      <Host style={{ position: "absolute", width: size, height: size }}>
        <Chart
          type="pie"
          data={marks.length ? marks : [{ x: "empty", y: 1, color: color.raised }]}
          showGrid={false}
          animate={false}
          pieStyle={{
            innerRadius: 0.8,
            angularInset: marks.length <= 1 ? 0 : 1.4,
            cornerRadius: marks.length <= 1 ? 0 : 3,
            opacity: 1,
          }}
        />
      </Host>
      <Text
        style={[s.value, { fontSize: size * 0.24, maxWidth: size * 0.62 }]}
        maxFontSizeMultiplier={1.2}
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {value}
      </Text>
      <Text
        style={[s.caption, { fontSize: Math.min(13, size * 0.103) }]}
        maxFontSizeMultiplier={1.15}
      >
        {label}
      </Text>
    </View>
  );
}

export function duration(seconds: number) {
  if (seconds < 60) return seconds + " sec";
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? minutes + " min"
    : Math.floor(minutes / 60) + " hr" + (minutes % 60 ? " " + (minutes % 60) + " min" : "");
}

// Both summaries read the same seven study days. On Today, only the
// rightmost bar contributes to the displayed value.
interface StudyMetricProps {
  /** Values in display order. */
  values: number[];
  /** Time recorded for this event. */
  time?: boolean;
  /** Current study day in the collection's scheduler. */
  today?: boolean;
}

export function StudyMetric({ values, time = false, today = false }: StudyMetricProps) {
  const label = time ? "Study time" : today ? "Reviewed" : "Answers";
  const total = today ? (values.at(-1) ?? 0) : sum(values);
  const value = time ? duration(total) : total.toLocaleString();
  const tint = time ? phaseMarks[0] : phaseMarks[2];
  const peak = Math.max(1, ...values);
  return (
    <View
      accessible
      accessibilityLabel={label + ", " + value}
      style={[
        today ? s.between : { justifyContent: "space-between" },
        { gap: today ? 6 : 10, flexGrow: 1 },
      ]}
    >
      <View style={{ gap: 2, maxWidth: "100%" }}>
        <View style={[s.row, { gap: 5 }]}>
          <Icon name={time ? "clock" : "checkmark.circle.fill"} tint={tint} size={16} />
          <Text style={[s.label, { fontSize: today ? 14 : 16, color: color.muted, flexShrink: 1 }]}>
            {label}
          </Text>
        </View>
        <Text
          maxFontSizeMultiplier={2}
          numberOfLines={time ? undefined : 1}
          adjustsFontSizeToFit={!time}
          style={[s.value, { fontSize: today ? 23 : 29, letterSpacing: -0.6 }]}
        >
          {value}
        </Text>
      </View>
      <View
        aria-hidden
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: today ? 3 : 6,
          height: today ? 32 : 40,
          ...(!today && { justifyContent: "space-between", maxWidth: 260 }),
        }}
      >
        {values.map((n, i) => (
          <View
            key={i}
            style={{
              height: n ? Math.max(3, (n / peak) * (today ? 32 : 40)) : 2,
              width: today ? 5 : 10,
              borderRadius: today ? 3 : 4,
              backgroundColor: n ? tint : color.line,
              opacity: today && i < values.length - 1 ? 0.3 : 1,
            }}
          />
        ))}
      </View>
    </View>
  );
}
