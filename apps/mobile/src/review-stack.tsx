import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { color } from "./ui";

// Never ask the scheduler for a preview card. Issuing a turn starts its
// review timer, so only the silhouettes are visible beneath the active card.
export function BackCard({
  level,
  lift,
  step,
  solid,
}: {
  level: number;
  lift: SharedValue<number>;
  step: number;
  solid: boolean;
}) {
  const motion = useAnimatedStyle(() => {
    const depth = level - lift.get();
    return {
      opacity: solid ? 1 : 0.67 - depth * 0.09,
      transform: [{ translateY: depth * step }, { scaleX: 1 - depth * 0.026 }],
    };
  });
  return <Animated.View aria-hidden pointerEvents="none" style={[styles.back, motion]} />;
}

const styles = StyleSheet.create({
  back: {
    ...StyleSheet.absoluteFill,
    borderRadius: 32,
    borderCurve: "continuous",
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    boxShadow: "0 3px 9px #0816381A",
  },
});
