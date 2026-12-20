import { memo, useEffect } from "react";
import { StyleSheet, View, useColorScheme, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Defs, RadialGradient, Rect, Stop, Svg } from "react-native-svg";
import type { Grade } from "./collection";

// Blend a staggered mesh of soft color fields. Every rating has a fixed
// hue. Its share of this session controls its spread, and the newest
// answer gives its field more weight.
const fields = [
  { x: 0.01, y: 0.27, angle: -32, hue: "#a793ff" },
  { x: 0.95, y: 0.54, angle: 32, hue: "#44d5ef" },
  { x: 0.04, y: 0.46, angle: 38, hue: "#ff4276", grade: "again" },
  { x: 0.32, y: 0.75, angle: -24, hue: "#ffab33", grade: "hard" },
  { x: 0.9, y: 0.36, angle: -36, hue: "#397aff", grade: "good" },
  { x: 0.88, y: 0.66, angle: 27, hue: "#00d69d", grade: "easy" },
] as const;

function Field({
  index,
  share,
  latest,
  phase,
}: {
  index: number;
  share: number;
  latest: boolean;
  phase: SharedValue<number>;
}) {
  const { width, height } = useWindowDimensions();
  const dark = useColorScheme() === "dark";
  const { x, y, angle, hue } = fields[index];
  const presence = useSharedValue(share);
  useEffect(() => {
    presence.set(
      withTiming(share + (latest ? 0.28 : 0), {
        duration: 780,
        easing: Easing.inOut(Easing.cubic),
      }),
    );
  }, [presence, share, latest]);
  const size = Math.min(width * 1.68, height * 0.99);
  const motion = useAnimatedStyle(() => {
    const t = phase.get() + index * 2.4;
    const strength = Math.sqrt(presence.get());
    return {
      opacity: Math.min(1, strength) * (dark ? 0.52 : 0.38),
      transform: [
        { translateX: (Math.sin(t) * 0.09 + Math.cos(2 * t) * 0.036) * size },
        { translateY: (Math.cos(t) * 0.075 + Math.sin(3 * t) * 0.025) * size },
        { rotate: angle + Math.sin(t) * 30 + "deg" },
        { scaleX: 0.72 + strength * 0.45 + Math.cos(t) * 0.08 },
        { scaleY: 0.41 + strength * 0.27 + Math.sin(2 * t) * 0.09 },
      ],
    };
  });
  // Animate the layer transform only. The vector is static throughout
  // each swipe and doesn't need new gradient stops on every frame.
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          left: x * width - size / 2,
          top: y * height - size / 2,
        },
        motion,
      ]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="field" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset={0} stopColor={hue} />
            <Stop offset={0.28} stopColor={hue} stopOpacity={0.79} />
            <Stop offset={0.69} stopColor={hue} stopOpacity={0.22} />
            <Stop offset={1} stopColor={hue} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#field)" />
      </Svg>
    </Animated.View>
  );
}

export const ReviewMesh = memo(function ReviewMesh({
  ratings,
  active,
}: {
  ratings: Grade[];
  active: boolean;
}) {
  const phase = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || !active) return;
    phase.set(0);
    phase.set(withRepeat(withTiming(Math.PI * 2, { duration: 22000, easing: Easing.linear }), -1));
    return () => cancelAnimation(phase);
  }, [phase, reduced, active]);
  const counts = { again: 0, hard: 0, good: 0, easy: 0 };
  for (const grade of ratings) counts[grade]++;
  return (
    <View
      pointerEvents="none"
      aria-hidden
      style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
    >
      {fields.map((field, index) => {
        const grade = "grade" in field ? field.grade : undefined;
        const share = grade
          ? counts[grade] / (ratings.length + 1)
          : 0.13 / (1 + ratings.length * 0.25);
        return (
          <Field
            key={field.hue}
            index={index}
            share={share}
            latest={!!grade && ratings[0] === grade}
            phase={phase}
          />
        );
      })}
    </View>
  );
});
