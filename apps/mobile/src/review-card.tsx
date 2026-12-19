import { ratingFeedbackMs } from "@orbit/contracts/study-review";
import { GlassView } from "expo-glass-effect";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  type PanGestureEvent,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { grades, type Grade, type Turn } from "./collection";
import { ReadingCard } from "./face";
import { swipeDirections, swipePreview, type SwipePreview } from "./review-swipe";
import { color, Icon, reviewTints, s } from "./ui";

const spring = { duration: 320, dampingRatio: 0.75 };

type ReviewCardProps = {
  turn: Turn;
  spacious: boolean;
  solid: boolean;
  revealed: boolean;
  enabled: boolean;
  selected?: Grade;
  rate: (grade: Grade) => void;
};

export function ReviewCard({
  turn,
  spacious,
  solid,
  revealed,
  enabled,
  selected,
  rate,
}: ReviewCardProps) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [fits, setFits] = useState(false);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const deal = useSharedValue(reduced ? 0 : 1);
  const exit = useSharedValue(0);
  useEffect(() => {
    deal.set(withTiming(0, { duration: 390, easing: Easing.out(Easing.back(1.25)) }));
  }, [deal]);
  const preview = useSharedValue<SwipePreview | null>(null);
  const threshold = Math.min(100, Math.min(width, height) * 0.2);
  // iOS resets pan translation at activation. A fast swipe can cross
  // the threshold before then, so measure from the initial touch.
  const start = useSharedValue({ x: 0, y: 0 });
  function onBegin(event: PanGestureEvent) {
    "worklet";
    start.set({ x: event.absoluteX, y: event.absoluteY });
  }
  function onUpdate(event: PanGestureEvent) {
    "worklet";
    const translationX = event.absoluteX - start.get().x;
    const translationY = event.absoluteY - start.get().y;
    preview.set(swipePreview(translationX, translationY, threshold));
    if (!reduced) {
      x.set(translationX);
      // Resist vertical travel past the threshold to keep the controls clear.
      y.set(threshold * Math.tanh(translationY / threshold));
    }
  }
  function onDeactivate(event: PanGestureEvent & { canceled: boolean }) {
    "worklet";
    const target = swipePreview(
      event.absoluteX - start.get().x,
      event.absoluteY - start.get().y,
      threshold,
    );
    preview.set(null);
    if (!event.canceled && target?.progress === 1) {
      scheduleOnRN(rate, target.grade);
    } else {
      x.set(withSpring(0, spring));
      y.set(withSpring(0, spring));
    }
  }
  // The handle is a sibling of the reading area. A scroll that drifts
  // onto it cannot start a rating, even at the end of the answer.
  const cardPan = usePanGesture({
    minDistance: 10,
    maxPointers: 1,
    onBegin,
    onUpdate,
    onDeactivate,
    enabled: enabled && fits,
  });
  const handlePan = usePanGesture({
    minDistance: 10,
    maxPointers: 1,
    onBegin,
    onUpdate,
    onDeactivate,
    enabled,
  });

  // Both taps and swipes leave in the accepted direction during the existing
  // feedback window. Each new turn mounts with fresh gesture state.
  useEffect(() => {
    if (!revealed || !selected || reduced) return;
    const direction = swipeDirections[selected];
    const timing = { duration: ratingFeedbackMs - 30, easing: Easing.in(Easing.quad) };
    x.set(withTiming(direction.x * width, timing));
    y.set(withTiming(direction.y * height, timing));
    exit.set(withTiming(1, timing));
  }, [revealed, selected, reduced, width, height, x, y, exit]);
  const handleStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - Math.abs(y.get()) / 40),
  }));
  const motion = useAnimatedStyle(() => ({
    opacity: selected ? 1 - exit.get() : 1,
    transform: [
      { translateX: x.get() },
      { translateY: y.get() + 32 * deal.get() },
      { scale: 1 - 0.11 * deal.get() },
      { rotate: Math.max(-10, Math.min(10, x.get() / 22)) + "deg" },
    ],
  }));

  return (
    <GestureHandlerRootView>
      <Animated.View style={[styles.card, motion]}>
        {solid ? (
          <View style={[s.panel, styles.surface]} />
        ) : (
          <GlassView pointerEvents="none" glassEffectStyle="regular" style={styles.surface} />
        )}
        <GestureDetector gesture={cardPan}>
          <ReadingCard spacious={spacious} face={turn.face} revealed={revealed} onFits={setFits} />
        </GestureDetector>
        {revealed && (
          <GestureDetector gesture={handlePan}>
            <Animated.View style={[styles.handle, handleStyle]} aria-hidden>
              <Icon
                name="arrow.up.and.down.and.arrow.left.and.right"
                size={15}
                tint={color.muted}
              />
              <Text maxFontSizeMultiplier={1.3} style={s.caption}>
                {fits ? "Swipe to rate" : "Swipe here to rate"}
              </Text>
            </Animated.View>
          </GestureDetector>
        )}
      </Animated.View>
      {revealed &&
        grades.map((grade, i) => (
          <RatingPreview
            key={grade}
            grade={grade}
            solid={solid}
            interval={turn.intervals[i]}
            preview={preview}
          />
        ))}
    </GestureHandlerRootView>
  );
}

function RatingPreview({
  grade,
  solid,
  interval,
  preview,
}: {
  grade: Grade;
  solid: boolean;
  interval: string;
  preview: SharedValue<SwipePreview | null>;
}) {
  const reduced = useReducedMotion();
  const { label, icon } = swipeDirections[grade];
  const tint = reviewTints[grade];
  const badge = useAnimatedStyle(() => {
    const target = preview.get();
    const progress = target?.grade === grade ? target.progress : 0;
    return {
      opacity: progress ? 1 : 0,
      transform: [{ scale: reduced ? 1 : 0.88 + progress * 0.12 }],
    };
  });
  const fill = useAnimatedStyle(() => ({
    transform: [{ scaleX: preview.get()?.progress ?? 0 }],
  }));
  const pending = useAnimatedStyle(() => ({ opacity: preview.get()?.progress === 1 ? 0 : 1 }));
  const ready = useAnimatedStyle(() => ({ opacity: preview.get()?.progress === 1 ? 1 : 0 }));
  return (
    <Animated.View aria-hidden pointerEvents="none" style={[styles.badge, badge]}>
      {solid ? (
        <View style={[styles.badgeSurface, { backgroundColor: tint }]} />
      ) : (
        <GlassView glassEffectStyle="regular" tintColor={tint} style={styles.badgeSurface} />
      )}
      <View style={[s.row, { gap: 7 }]}>
        <Icon name={icon} size={20} tint="#ffffff" />
        <Text maxFontSizeMultiplier={1.3} style={[s.label, styles.white]}>
          {label}
        </Text>
        <Text maxFontSizeMultiplier={1.3} style={[s.sub, styles.white]}>
          {interval}
        </Text>
      </View>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, fill]} />
      </View>
      <View style={{ alignItems: "center" }}>
        <Animated.Text
          maxFontSizeMultiplier={1.3}
          style={[s.caption, styles.white, { position: "absolute" }, pending]}
        >
          Keep swiping
        </Animated.Text>
        <Animated.Text maxFontSizeMultiplier={1.3} style={[styles.release, styles.white, ready]}>
          Release to rate
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, overflow: "hidden", borderRadius: 32, borderCurve: "continuous" },
  surface: { ...StyleSheet.absoluteFill, borderRadius: 32 },
  handle: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  badge: {
    position: "absolute",
    top: 14,
    alignSelf: "center",
    alignItems: "center",
    borderRadius: 22,
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 8,
  },
  badgeSurface: { ...StyleSheet.absoluteFill, borderRadius: 22 },
  white: {
    color: "#ffffff",
    textShadowColor: "#1921384D",
    textShadowOffset: { width: 0, height: 0.5 },
    textShadowRadius: 1,
  },
  track: { width: "100%", height: 4, backgroundColor: "rgba(255,255,255,0.3)", borderRadius: 2 },
  fill: { backgroundColor: "#ffffff", height: 4, borderRadius: 2, transformOrigin: "left" },
  release: { fontSize: 13, fontWeight: "600" },
});
