import { useStudyLayout } from "./layout";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Button as NativeButton, Host, Label } from "@expo/ui/swift-ui";
import {
  buttonStyle,
  controlSize,
  disabled as disable,
  dynamicTypeSize,
  font,
  foregroundStyle,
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
  useWindowDimensions,
  ScrollView,
  Text,
  View,
  type ColorValue,
} from "react-native";
import { sum, type Day, type Deck } from "./collection";

import { color, s, cardInset, pageInset, phaseMarks } from "./theme";
export {
  color,
  s,
  cardInset,
  pageInset,
  gradeColors,
  phaseMarks,
  ratingMarks,
  reviewTints,
} from "./theme";
interface IconProps {
  /** Symbol or setting key to look up. */
  name: SFSymbol;
  /** Size used to lay out this icon. */
  size?: number;
  /** Color applied to the foreground. */
  tint?: ColorValue;
}

export function Icon({ name, size = 20, tint = color.accent }: IconProps) {
  return (
    <SymbolView
      accessible={false}
      aria-hidden={true}
      name={name}
      size={size}
      tintColor={tint}
      weight="medium"
      style={{ width: size + 2, height: size + 2 }}
    />
  );
}
export const glassAvailable = isGlassEffectAPIAvailable() && isLiquidGlassAvailable();

export const inlineButtonWidth = (fontScale: number) => 50 + 122 * Math.min(1.7, fontScale);

interface ButtonProps {
  /** Human-readable text identifying this control. */
  label: string;
  /** Use the lower-emphasis visual style. */
  secondary?: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled?: boolean;
  /** Symbol displayed alongside the label. */
  icon?: SFSymbol;
  /** Render in the surrounding flow. */
  inline?: boolean;
}
interface PressButtonProps extends ButtonProps {
  /** Handles activation of the control. */
  press: () => void;
  /** Primary action offered to the user. */
  action?: never;
}
interface ActionButtonProps extends ButtonProps {
  /** Performs the operation when the control is activated. */
  action: ButtonAction;
  /** Excludes a synchronous press handler when an action is supplied. */
  press?: never;
}
export function Button({
  label,
  press,
  action,
  secondary = false,
  disabled = false,
  icon,
  inline = false,
}: PressButtonProps | ActionButtonProps) {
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
            ...(!secondary ? [foregroundStyle(color.actionInk)] : []),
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
interface ScreenFrameProps extends PropsWithChildren<{ transparent?: boolean }> {}

export function ScreenFrame({ children, transparent = false }: ScreenFrameProps) {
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

interface PageProps extends PropsWithChildren<{
  compact?: boolean;
  editing?: boolean;
  maxWidth?: number;
}> {}

export function Page({ children, compact = false, editing = false, maxWidth = 720 }: PageProps) {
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
interface SkeletonProps extends Pick<ViewStyle, "width" | "height"> {}

export function Skeleton({ width = "100%", height = 16 }: SkeletonProps) {
  return (
    <View style={{ width, height, borderRadius: 8, backgroundColor: color.line, opacity: 0.7 }} />
  );
}

interface LoadErrorProps {
  /** Failure to report for the current operation. */
  error: string;
  /** Repeats the failed operation. */
  retry?: ButtonAction;
}

export function LoadError({ error, retry }: LoadErrorProps) {
  return (
    <View style={[s.screen, s.center]}>
      <Text accessibilityRole="alert" style={s.body}>
        {error || "Unable to open collection."}
      </Text>
      {retry && <Button secondary label="Try again" action={retry} />}
    </View>
  );
}
interface TabStackProps {
  /** Label shown at the top of the hierarchy. */
  rootTitle?: string;
}

export function TabStack({ rootTitle }: TabStackProps) {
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
// Virtualized lists paint the rounded group one row at a time.
export function groupRow(index: number, length: number) {
  return [
    s.group,
    index > 0 && { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
    index < length - 1 && { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  ];
}

// List rows supply their own insets to preserve full-width touch targets.
interface CardHeaderProps extends PropsWithChildren<{ title: string; inset?: boolean }> {}

export function CardHeader({ title, inset = false, children }: CardHeaderProps) {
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

interface WeekProps {
  /** Study days included in this view. */
  days: Day[];
}

export function Week({ days }: WeekProps) {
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
              backgroundColor: active ? (today ? color.action : color.selected) : color.raised,
              borderWidth: 1.5,
              borderColor: today ? color.action : "transparent",
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: active ? (today ? color.actionInk : color.accent) : color.muted,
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
export const phases = [color.blue, color.pink, color.green];
export const names = ["New", "Learning", "Review"];
interface StateProps {
  /** Scheduling queue that currently owns this card. */
  queue: number;
}

export function State({ queue }: StateProps) {
  const phase = queue === 0 ? 0 : queue === 2 ? 2 : 1;
  return (
    <View style={[s.row, { gap: 6 }]}>
      <Dot tint={queue < 0 ? color.muted : phaseMarks[phase]} />
      <Text style={s.caption}>
        {queue === -1 ? "Suspended" : queue < 0 ? "Buried" : names[phase]}
      </Text>
    </View>
  );
}
interface DotProps {
  /** Color applied to the foreground. */
  tint: ColorValue;
}

export function Dot({ tint }: DotProps) {
  return <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tint }} />;
}
interface CountProps {
  /** Count to display. */
  n: number;
}

export function Count({ n }: CountProps) {
  return (
    <Text
      style={[
        s.caption,
        {
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: 12,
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
interface PhaseBarProps {
  /** Totals grouped by category. */
  counts: number[];
  /** Total number of matching items. */
  total?: number;
}

export function PhaseBar({ counts, total = sum(counts) }: PhaseBarProps) {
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
          <View
            key={names[i]}
            style={{ flex: n, borderRadius: 3, backgroundColor: phaseMarks[i] }}
          />
        ) : null,
      )}
      {total > sum(counts) && <View style={{ flex: total - sum(counts) }} />}
    </View>
  );
}
interface LegendProps {
  /** Totals grouped by category. */
  counts: number[];
  /** Hide the empty in the legend. */
  hideEmpty?: boolean;
}

export function Legend({ counts, hideEmpty }: LegendProps) {
  return (
    <View style={[s.row, { flexWrap: "wrap", columnGap: 18, rowGap: 7 }]}>
      {counts.map((n, i) =>
        hideEmpty && !n ? null : (
          <View style={[s.row, { gap: 5 }]} key={names[i]}>
            <Dot tint={phaseMarks[i]} />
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
interface PhaseTotalsProps {
  /** Totals grouped by category. */
  counts: number[];
}

export function PhaseTotals({ counts }: PhaseTotalsProps) {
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
