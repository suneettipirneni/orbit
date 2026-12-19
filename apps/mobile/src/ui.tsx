import { useStudyLayout } from "./layout";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Button as NativeButton, Host, Label } from "@expo/ui/swift-ui";
import {
  buttonStyle,
  controlSize,
  disabled as disable,
  dynamicTypeSize,
  font,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { isLiquidGlassAvailable, isGlassEffectAPIAvailable } from "expo-glass-effect";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { Stack } from "expo-router";
import { createContext, useContext, type PropsWithChildren } from "react";
import { useButtonAction, type ButtonAction } from "@orbit/react-hooks";
import {
  type ViewStyle,
  DynamicColorIOS,
  useWindowDimensions,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ColorValue,
} from "react-native";
import { sum, type Day, type Deck } from "./collection";

const pair = (dark: string, light: string) => DynamicColorIOS({ dark, light });
export const color = {
  bg: pair("#000000", "#f2f2f7"),
  canvas: pair("#111215", "#f5f6f9"),
  violet: pair("#b094ff", "#6d40be"),
  selected: pair("#152f50", "#dfedff"),
  surface: pair("#1c1c1e", "#ffffff"),
  inset: pair("#24262c", "#ffffff"),
  raised: pair("#393940", "#e9ebf1"),
  text: pair("#fafafa", "#141416"),
  muted: pair("#aeafb6", "#61616b"),
  line: pair("#383a41", "#dcdee6"),
  blue: pair("#5ab2ff", "#0063cd"),
  action: "#0068d9",
  green: pair("#42e7b1", "#007962"),
  activeDay: pair("#143d35", "#d9f7ed"),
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

export function Icon({
  name,
  size = 20,
  tint = color.blue,
}: {
  name: SFSymbol;
  size?: number;
  tint?: ColorValue;
}) {
  return (
    <SymbolView
      accessible={false}
      aria-hidden={true}
      name={name}
      size={size}
      tintColor={tint}
      weight="semibold"
      style={{ width: size + 2, height: size + 2 }}
    />
  );
}
export const glassAvailable = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

export const inlineButtonWidth = (fontScale: number) => 50 + 122 * Math.min(1.7, fontScale);

export function Button({
  label,
  press,
  action,
  secondary = false,
  disabled = false,
  icon,
  inline = false,
}: {
  label: string;
  secondary?: boolean;
  disabled?: boolean;
  icon?: SFSymbol;
  inline?: boolean;
} & ({ press: () => void; action?: never } | { action: ButtonAction; press?: never })) {
  const { pending, activate } = useButtonAction();
  const { fontScale } = useWindowDimensions();
  const style = glassAvailable
    ? secondary
      ? "glass"
      : "glassProminent"
    : secondary
      ? "bordered"
      : "borderedProminent";
  return (
    <Host
      matchContents={inline ? false : { vertical: true }}
      style={
        inline
          ? {
              maxWidth: "100%",
              width: inlineButtonWidth(fontScale),
              height: 34 + 20 * Math.min(1.7, fontScale),
            }
          : { width: "100%" }
      }
      modifiers={[dynamicTypeSize({ max: "accessibility1" })]}
    >
      <NativeButton
        onPress={() => {
          if (!disabled) activate(press, action);
        }}
        modifiers={[
          buttonStyle(style),
          controlSize("large"),
          disable(disabled || pending),
          ...(!secondary ? [tint(color.action)] : []),
        ]}
      >
        <Label
          title={label}
          systemImage={icon}
          modifiers={[
            font({ textStyle: inline ? "subheadline" : "headline", weight: "semibold" }),
            frame({ maxWidth: inline ? undefined : Infinity, minHeight: inline ? 20 : 26 }),
          ]}
        />
      </NativeButton>
    </Host>
  );
}
// The split host already clears the vertical system bars for both columns.
export const InSplitView = createContext(false);
export function ScreenFrame({
  children,
  transparent = false,
}: PropsWithChildren<{ transparent?: boolean }>) {
  const inSplit = useContext(InSplitView);
  return (
    <SafeAreaView
      edges={inSplit ? [] : ["left", "right"]}
      style={transparent ? { flex: 1 } : s.screen}
    >
      {children}
    </SafeAreaView>
  );
}
// The Duo's tab strip can sit along either side. Inset the resting
// content, keeping the scroll viewport wide enough to pass under glass.
export function usePageEdges(maxWidth = 720) {
  const inSplit = useContext(InSplitView);
  const insets = useSafeAreaInsets();
  const left = inSplit ? 0 : insets.left;
  const right = inSplit ? 0 : insets.right;
  const padding = { paddingLeft: pageInset + left, paddingRight: pageInset + right };
  return {
    padding,
    page: { ...padding, maxWidth: maxWidth + left + right },
    edge: { marginLeft: -padding.paddingLeft, marginRight: -padding.paddingRight },
  };
}

export function Page({
  children,
  compact = false,
  editing = false,
  maxWidth = 720,
}: PropsWithChildren<{ compact?: boolean; editing?: boolean; maxWidth?: number }>) {
  const edges = usePageEdges(maxWidth);
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets={editing}
      keyboardShouldPersistTaps="handled"
      style={s.screen}
      contentContainerStyle={[s.page, edges.page, compact && { gap: 18, paddingTop: 8 }]}
    >
      {children}
    </ScrollView>
  );
}
export function Skeleton({ width = "100%", height = 16 }: Pick<ViewStyle, "width" | "height">) {
  return (
    <View style={{ width, height, borderRadius: 8, backgroundColor: color.line, opacity: 0.7 }} />
  );
}

export function LoadError({ error, retry }: { error: string; retry?: ButtonAction }) {
  return (
    <View style={[s.screen, s.center]}>
      <Text accessibilityRole="alert" style={s.body}>
        {error || "Unable to open collection."}
      </Text>
      {retry && <Button secondary label="Try again" action={retry} />}
    </View>
  );
}
export function TabStack({ rootTitle }: { rootTitle?: string }) {
  // Configure the stack before its first render, including while a pane is
  // suspended, so a default route title never covers a split toolbar.
  const { wide, pad } = useStudyLayout();
  return (
    <Stack
      screenOptions={({ route }) => {
        const root = route.name === "index";
        const large = (root && !!rootTitle) || (pad && route.name === "deck");
        const split =
          !pad &&
          wide &&
          ((root && (!rootTitle || rootTitle === "Decks")) || route.name === "cards");
        return {
          title: root ? (rootTitle ?? "") : "",
          headerShown: !split,
          headerLargeTitleEnabled: large,
          headerTransparent: true,
          scrollEdgeEffects: { top: "soft", bottom: "soft" },
          headerLargeTitleShadowVisible: false,
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: color.bg },
        };
      }}
    />
  );
}
export const cardInset = 18;
export const pageInset = 20;
// Virtualized lists paint the rounded group one row at a time.
export function groupRow(index: number, length: number) {
  return [
    s.panel,
    index > 0 && { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
    index < length - 1 && { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  ];
}

// List rows supply their own insets to preserve full-width touch targets.
export function CardHeader({
  title,
  inset = false,
  children,
}: PropsWithChildren<{ title: string; inset?: boolean }>) {
  return (
    <View
      style={[
        s.between,
        inset && { paddingTop: cardInset, paddingHorizontal: cardInset, paddingBottom: 5 },
      ]}
    >
      <Text accessibilityRole="header" style={[s.heading, { flexShrink: 1 }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Week({ days }: { days: Day[] }) {
  return (
    <View style={{ flexDirection: "row", gap: 4, flexWrap: "wrap" }}>
      {days.map((day, i) => {
        const date = new Date(day.date),
          active = sum(day.ratings) > 0,
          today = i === days.length - 1;
        return (
          <View
            key={day.date}
            accessible
            accessibilityLabel={date.toLocaleDateString() + ", " + sum(day.ratings) + " reviews"}
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: active ? (today ? color.green : color.activeDay) : color.raised,
              borderWidth: 1.5,
              borderColor: today ? color.green : "transparent",
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: active ? (today ? color.onGreen : color.green) : color.muted,
              }}
            >
              {date.toLocaleDateString("en", { weekday: "narrow" })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
export const phases = [color.blue, color.orange, color.green];
export const names = ["New", "Learning", "Review"];
export function State({ queue }: { queue: number }) {
  const phase = queue === 0 ? 0 : queue === 2 ? 2 : 1;
  return (
    <View style={[s.row, { gap: 6 }]}>
      <Dot tint={queue < 0 ? color.muted : phases[phase]} />
      <Text style={s.caption}>
        {queue === -1 ? "Suspended" : queue < 0 ? "Buried" : names[phase]}
      </Text>
    </View>
  );
}
export function Dot({ tint }: { tint: ColorValue }) {
  return <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tint }} />;
}
export function Count({ n }: { n: number }) {
  return (
    <Text
      style={[
        s.caption,
        {
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: 6,
          overflow: "hidden",
          backgroundColor: color.raised,
          fontVariant: ["tabular-nums"],
        },
      ]}
    >
      {n}
    </Text>
  );
}
export function PhaseBar({ counts, total = sum(counts) }: { counts: number[]; total?: number }) {
  return (
    <View
      style={{
        height: 6,
        flexDirection: "row",
        gap: 2,
        borderRadius: 4,
        overflow: "hidden",
        backgroundColor: color.raised,
      }}
    >
      {counts.map((n, i) =>
        n > 0 ? (
          <View key={names[i]} style={{ flex: n, borderRadius: 3, backgroundColor: phases[i] }} />
        ) : null,
      )}
      {total > sum(counts) && <View style={{ flex: total - sum(counts) }} />}
    </View>
  );
}
export function Legend({ counts, hideEmpty }: { counts: number[]; hideEmpty?: boolean }) {
  return (
    <View style={[s.row, { flexWrap: "wrap", columnGap: 18, rowGap: 7 }]}>
      {counts.map((n, i) =>
        hideEmpty && !n ? null : (
          <View style={[s.row, { gap: 5 }]} key={names[i]}>
            <Dot tint={phases[i]} />
            <Text maxFontSizeMultiplier={1.5} style={s.caption}>
              <Text style={{ color: color.text, fontVariant: ["tabular-nums"] }}>{n}</Text>{" "}
              {names[i].toLowerCase()}
            </Text>
          </View>
        ),
      )}
    </View>
  );
}
export const phaseCounts = (d: Deck) => [d.newCount, d.learnCount, d.reviewCount];
export function PhaseTotals({ counts }: { counts: number[] }) {
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale > 1.3 || width < 350;
  if (stacked) return <Legend counts={counts} />;
  return (
    <View style={[s.row, { gap: 6 }]}>
      {counts.map((count, i) => (
        <View key={names[i]} accessible style={{ flex: 1, alignItems: "center", gap: 2 }}>
          <Text adjustsFontSizeToFit numberOfLines={1} style={[s.value, { color: phases[i] }]}>
            {count.toLocaleString()}
          </Text>
          <Text style={s.caption}>{names[i]}</Text>
        </View>
      ))}
    </View>
  );
}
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
    borderRadius: 24,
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
  heading: { color: color.text, fontSize: 20, fontWeight: "700", letterSpacing: -0.45 },
  label: { color: color.text, fontSize: 17, fontWeight: "600", letterSpacing: -0.25 },
  body: { color: color.text, fontSize: 17 },
  sub: { color: color.muted, fontSize: 15 },
  value: { fontSize: 22, fontWeight: "700", color: color.text, fontVariant: ["tabular-nums"] },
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
