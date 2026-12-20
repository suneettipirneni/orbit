import { usePreference } from "./preferences";
import { GlassView } from "expo-glass-effect";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  useTapGesture,
  useExclusiveGestures,
  type PanGestureEvent,
  type PanGestureActiveEvent,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { grades, type Grade, type Turn } from "./collection";
import { ReadingCard } from "./face";
import { BackCard } from "./review-stack";
import {
  flight,
  stackLayers,
  swipeDirections,
  swipePreview,
  type SwipePreview,
} from "./review-swipe";
import { color, Icon, reviewTints, s } from "./ui";

const spring = { stiffness: 275, damping: 25, mass: 0.86 };

type ReviewCardProps = {
  turn: Turn;
  spacious: boolean;
  solid: boolean;
  revealed: boolean;
  enabled: boolean;
  selected?: Grade;
  rate: (grade: Grade) => void;
  reveal: () => void;
};

export function ReviewCard({
  turn,
  spacious,
  solid,
  revealed,
  enabled,
  selected,
  reveal,
  rate,
}: ReviewCardProps) {
  const { width, height } = useWindowDimensions();
  const swipe = usePreference("swipe");
  const reduced = useReducedMotion();
  const [fits, setFits] = useState(false);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const deal = useSharedValue(reduced ? 0 : 1);
  const exit = useSharedValue(0);
  const velocity = useSharedValue({ x: 0, y: 0 });
  const step = height < 580 ? 2 : 3.5;
  const layers = stackLayers(turn.remaining);
  const lift = useDerivedValue(() => {
    const drag = Math.hypot(x.get(), y.get());
    return Math.min(1, Math.max(exit.get(), drag / 230)) * 0.8;
  });
  useEffect(() => {
    deal.set(withSpring(0, spring));
  }, [deal]);
  const preview = useSharedValue<SwipePreview | null>(null);
  const threshold = Math.min(78, Math.min(width, height) * 0.17);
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
      y.set(translationY);
    }
  }
  function onDeactivate(event: PanGestureActiveEvent & { canceled: boolean }) {
    "worklet";
    const target = swipePreview(
      event.absoluteX - start.get().x,
      event.absoluteY - start.get().y,
      threshold,
    );
    preview.set(null);
    if (enabled && !event.canceled && target?.progress === 1) {
      velocity.set({ x: event.velocityX, y: event.velocityY });
      scheduleOnRN(rate, target.grade);
    } else {
      x.set(withSpring(0, { ...spring, velocity: event.velocityX * 0.28 }));
      y.set(withSpring(0, { ...spring, velocity: event.velocityY * 0.28 }));
    }
  }
  // Preserve native media controls and links in custom templates. A drag
  // to scroll or a long press to select text should never reveal a card.
  const canReveal =
    enabled &&
    !revealed &&
    !/<(?:a|audio|video|input|select|button|textarea|summary|details)\b|\[sound:/i.test(
      turn.face.front,
    );
  const tap = useTapGesture({
    enabled: canReveal,
    maxDistance: 9,
    maxDuration: 320,
    onActivate: () => {
      "worklet";
      scheduleOnRN(reveal);
    },
  });
  // The handle is a sibling of the reading area. A scroll that drifts
  // onto it cannot start a rating, even at the end of the answer.
  const cardPan = usePanGesture({
    minDistance: 6,
    maxPointers: 1,
    onBegin,
    onUpdate,
    onDeactivate,
    enabled: swipe && enabled && revealed && fits,
  });
  const cardGesture = useExclusiveGestures(tap, cardPan);
  const handlePan = usePanGesture({
    minDistance: 6,
    maxPointers: 1,
    onBegin,
    onUpdate,
    onDeactivate,
    enabled: swipe && enabled && revealed,
  });

  // Follow the release trajectory. Tapping a rating starts from rest.
  useEffect(() => {
    if (!revealed || !selected || reduced) return;
    const speed = velocity.get();
    const end = flight(selected, width, height, x.get(), y.get(), speed.x, speed.y);
    const timing = { duration: end.duration, easing: Easing.bezier(0.25, 0.16, 0.55, 1) };
    x.set(withTiming(end.x, timing));
    y.set(withTiming(end.y, timing));
    exit.set(withTiming(1, timing));
  }, [revealed, selected, reduced, width, height, x, y, exit, velocity]);
  const handleStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - Math.hypot(x.get(), y.get()) / 60),
  }));
  const motion = useAnimatedStyle(() => ({
    opacity: Math.min(1, (1 - exit.get()) * 2),
    transform: [
      { translateX: x.get() },
      { translateY: y.get() + step * 0.2 * deal.get() },
      { scaleX: 1 - 0.008 * deal.get() },
      { rotate: Math.max(-14, Math.min(14, x.get() / 16)) + "deg" },
    ],
  }));

  return (
    <GestureHandlerRootView>
      <View style={{ flex: 1, marginBottom: step * layers.length }}>
        {layers.map((level) => (
          <BackCard key={level} level={level} lift={lift} step={step} solid={solid} />
        ))}
        <Animated.View
          style={[styles.card, motion]}
          accessible={canReveal && !turn.face.front.includes("<")}
          accessibilityRole={canReveal ? "button" : undefined}
          accessibilityHint={canReveal ? "Reveals the answer" : undefined}
          onAccessibilityTap={canReveal ? reveal : undefined}
        >
          {solid ? (
            <View style={[s.panel, styles.surface]} />
          ) : (
            <GlassView pointerEvents="none" glassEffectStyle="regular" style={styles.surface} />
          )}
          <GestureDetector gesture={cardGesture}>
            {/* Keep a stable hit target across native, web and loading faces. */}
            <View collapsable={false} style={{ flex: 1 }}>
              <ReadingCard
                spacious={spacious}
                face={turn.face}
                revealed={revealed}
                onFits={setFits}
              />
            </View>
          </GestureDetector>
          {swipe && revealed && !fits && (
            <GestureDetector gesture={handlePan}>
              <Animated.View style={[styles.handle, handleStyle]} aria-hidden>
                <View
                  style={{
                    height: 5,
                    width: 40,
                    borderRadius: 3,
                    backgroundColor: color.muted,
                    opacity: 0.45,
                  }}
                />
              </Animated.View>
            </GestureDetector>
          )}
        </Animated.View>
        {swipe &&
          revealed &&
          grades.map((grade, i) => (
            <RatingPreview
              key={grade}
              grade={grade}
              solid={solid}
              interval={turn.intervals[i]}
              preview={preview}
            />
          ))}
      </View>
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
      opacity: Math.min(1, progress * 3),
      transform: [{ scale: reduced ? 1 : 0.84 + progress * 0.16 }],
    };
  });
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
  card: {
    boxShadow: "0 5px 18px #08163818",
    flex: 1,
    overflow: "hidden",
    borderRadius: 32,
    borderCurve: "continuous",
  },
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
    top: 18,
    alignSelf: "center",
    alignItems: "center",
    borderRadius: 26,
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 3,
  },
  badgeSurface: { ...StyleSheet.absoluteFill, borderRadius: 26 },
  white: {
    color: "#ffffff",
    textShadowColor: "#19213880",
    textShadowOffset: { width: 0, height: 0.5 },
    textShadowRadius: 1,
  },
  release: { fontSize: 13, fontWeight: "600" },
});
