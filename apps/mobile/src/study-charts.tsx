import { Chart, Host, type ChartDataPoint } from "@expo/ui/swift-ui";
import { Text, View } from "react-native";
import { s } from "./ui";

export function Ring({
  data,
  value,
  label,
  size,
}: {
  data: ChartDataPoint[];
  value: string;
  label: string;
  size: number;
}) {
  const marks = data.filter((item) => item.y > 0);
  return (
    <View
      aria-hidden
      style={{ width: size, height: size, justifyContent: "center", alignItems: "center" }}
    >
      <Host style={{ position: "absolute", width: size, height: size }}>
        <Chart
          type="pie"
          data={marks}
          showGrid={false}
          animate={false}
          pieStyle={{
            innerRadius: 0.75,
            angularInset: marks.length === 1 ? 0 : 1.4,
            cornerRadius: marks.length === 1 ? 0 : 3,
            opacity: 1,
          }}
        />
      </Host>
      <Text
        style={[s.value, { fontSize: size * 0.205, maxWidth: size * 0.62 }]}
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
