import { DynamicColorIOS, StyleSheet } from "react-native";
const pair = (dark: string, light: string) => DynamicColorIOS({ dark, light });
export const color = {
  bg: pair("#141416", "#f5f5f5"),
  canvas: pair("#171719", "#f5f5f5"),
  violet: pair("#b094ff", "#6d40be"),
  selected: pair("#202f51", "#ebf1ff"),
  surface: pair("#242427", "#ffffff"),
  inset: pair("#303034", "#ffffff"),
  raised: pair("#39393e", "#efeff1"),
  text: pair("#f6f5f7", "#1a1a1e"),
  muted: pair("#adadb5", "#66666e"),
  line: pair("#3e3e43", "#e4e3e6"),
  blue: pair("#5ab2ff", "#0466cb"),
  accent: pair("#8bb7ff", "#244fcf"),
  action: "#2855e4",
  actionInk: "#ffffff",
  pink: pair("#ff92bb", "#a42055"),
  forecast: pair("#38577b", "#bedbff"),
  green: pair("#42e7b1", "#007962"),
  orange: pair("#ffbd53", "#9c5700"),
  red: pair("#ff878f", "#b72440"),
};
// Match the workspace charts without lightening small rating labels.
const mark = (light: string, dark: string, highContrastLight: string, highContrastDark: string) =>
  DynamicColorIOS({ light, dark, highContrastLight, highContrastDark });
export const ratingMarks = [
  mark("#ff82ad", "#ff92bb", "#b72440", "#ff878f"),
  mark("#a28af4", "#bba6ff", "#6d40be", "#b094ff"),
  mark("#528df6", "#6ca9ff", "#0466cb", "#5ab2ff"),
  mark("#30b67c", "#50ce9d", "#007962", "#42e7b1"),
];
export const phaseMarks = [ratingMarks[2], ratingMarks[0], ratingMarks[3]];
export const gradeColors = [color.red, color.violet, color.blue, color.green];

// Keep the stronger fills when iOS Increase Contrast is enabled.
const reviewTint = (fill: string, strong: string) =>
  DynamicColorIOS({
    light: fill,
    dark: fill,
    highContrastLight: strong,
    highContrastDark: strong,
  });
export const reviewTints = {
  again: reviewTint("#c62e61", "#C02747"),
  hard: reviewTint("#7347cf", "#6639B0"),
  good: reviewTint("#2855e4", "#1062C9"),
  easy: reviewTint("#087b59", "#05765B"),
};

export const cardInset = 18;
export const pageInset = 20;
const groupSurface = {
  backgroundColor: color.surface,
  borderRadius: 19,
  borderCurve: "continuous",
  overflow: "hidden",
} as const;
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
  // A virtualized group shares one silhouette. Keep shadows off its rows.
  group: groupSurface,
  panel: {
    ...groupSurface,
    boxShadow: "0 1px 3px #27233108, 0 6px 18px -8px #27233117",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  title: { color: color.text, fontSize: 26, fontWeight: "600", letterSpacing: -0.75 },
  heading: { color: color.text, fontSize: 19, fontWeight: "600", letterSpacing: -0.45 },
  label: { color: color.text, fontSize: 17, fontWeight: "600", letterSpacing: -0.25 },
  body: { color: color.text, fontSize: 17 },
  sub: { color: color.muted, fontSize: 15 },
  value: {
    fontSize: 24,
    fontWeight: "500",
    letterSpacing: -0.6,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    minHeight: 50,
  },
  link: { fontSize: 17, fontWeight: "500", color: color.accent },
});
