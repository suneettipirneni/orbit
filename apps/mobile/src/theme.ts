import { DynamicColorIOS, StyleSheet } from "react-native";

const pair = (dark: string, light: string) => DynamicColorIOS({ dark, light });
export const color = {
  bg: pair("#000000", "#ffffff"),
  canvas: pair("#111215", "#f5f6f9"),
  violet: pair("#b094ff", "#6d40be"),
  selected: pair("#152f50", "#dfedff"),
  surface: pair("#191a1e", "#f5f6f9"),
  inset: pair("#24262c", "#ffffff"),
  raised: pair("#393940", "#e9ebf1"),
  text: pair("#f3f4f7", "#171d27"),
  muted: pair("#aaadb8", "#596476"),
  line: pair("#383a41", "#dcdee6"),
  blue: pair("#62b4ff", "#0861c4"),
  action: "#0968d9",
  green: pair("#35d8a5", "#08795c"),
  onGreen: pair("#081e20", "#ffffff"),
  orange: pair("#ffbd53", "#9c5700"),
  red: pair("#ff878f", "#b72440"),
};
export const gradeColors = [color.red, color.orange, color.blue, color.green];

// Keep the stronger fills when iOS Increase Contrast is enabled.
const reviewTint = (pastel: string, strong: string) =>
  DynamicColorIOS({
    light: pastel,
    dark: pastel,
    highContrastLight: strong,
    highContrastDark: strong,
  });
export const reviewTints = {
  again: reviewTint("#D7758C", "#C02747"),
  hard: reviewTint("#CB8658", "#AE5006"),
  good: reviewTint("#798EDB", "#1062C9"),
  easy: reviewTint("#55A38E", "#05765B"),
};

export const cardInset = 18;
export const pageInset = 20;
export const s = StyleSheet.create({
  caption: { fontSize: 13, color: color.muted, fontWeight: "500" },
  screen: { flex: 1, backgroundColor: color.bg },
  page: {
    paddingHorizontal: pageInset,
    paddingTop: 14,
    paddingBottom: 38,
    gap: 18,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  pad: { padding: cardInset, gap: 14 },
  center: { justifyContent: "center", alignItems: "center", gap: 18, padding: 24 },
  panel: {
    backgroundColor: color.surface,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  title: { color: color.text, fontSize: 26, fontWeight: "700", letterSpacing: -0.55 },
  heading: { color: color.text, fontSize: 18, fontWeight: "600", letterSpacing: -0.3 },
  label: { color: color.text, fontSize: 17, fontWeight: "600", letterSpacing: -0.25 },
  body: { color: color.text, fontSize: 17 },
  sub: { color: color.muted, fontSize: 15 },
  value: { fontSize: 22, fontWeight: "600", color: color.text, fontVariant: ["tabular-nums"] },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  item: {
    flexDirection: "row",
    gap: 14,
    alignItems: "center",
    paddingHorizontal: cardInset,
    paddingVertical: 15,
    minHeight: 54,
  },
  field: {
    fontSize: 17,
    color: color.text,
    padding: 15,
    backgroundColor: color.surface,
    borderRadius: 15,
    minHeight: 50,
  },
  link: { fontSize: 17, fontWeight: "500", color: color.blue },
});
