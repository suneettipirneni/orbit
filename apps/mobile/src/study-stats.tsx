import { Gauge, Host, HStack, Text, VStack } from "@expo/ui/swift-ui";
import {
  Animation,
  animation,
  accessibilityElement,
  accessibilityLabel,
  contentTransition,
  dynamicTypeSize,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  kerning,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { GlassView } from "expo-glass-effect";
import { View, useWindowDimensions } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { names, color, phases, glassAvailable } from "./ui";

const transition = Animation.easeOut({ duration: 0.25 });

export function StudyStats({
  counts,
  answers,
  remaining,
  solid,
}: {
  solid: boolean;
  counts: number[];
  answers: number;
  remaining: number;
}) {
  const glass = glassAvailable && !solid;
  const Surface = glass ? GlassView : View;
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const compact = width < 375 || height < 740 || counts.some((n) => n >= 1000);
  const progress = answers / Math.max(1, answers + remaining);
  const percent = Math.floor(progress * 100);
  const digits = (value: number, countsDown: boolean) => [
    monospacedDigit(),
    lineLimit(1),
    minimumScaleFactor(0.55),
    ...(reduced
      ? []
      : [contentTransition("numericText", { countsDown }), animation(transition, value)]),
  ];
  return (
    <Surface
      style={{
        backgroundColor: glass ? undefined : color.surface,
        borderRadius: 24,
        borderCurve: "continuous",
        width: "100%",
        maxWidth: 520,
        alignSelf: "center",
        paddingHorizontal: compact ? 8 : 14,
        paddingVertical: 10,
      }}
    >
      <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
        <HStack spacing={compact ? 2 : 8} modifiers={[dynamicTypeSize({ max: "xLarge" })]}>
          <HStack
            spacing={7}
            modifiers={[
              accessibilityElement("ignore"),
              accessibilityLabel(`${answers} reviewed, ${remaining} remaining`),
            ]}
          >
            <Gauge
              value={progress}
              modifiers={[
                gaugeStyle("circularCapacity"),
                tint(color.red),
                ...(reduced ? [] : [animation(transition, progress)]),
              ]}
              currentValueLabel={
                <Text
                  modifiers={[
                    font({ size: 14, weight: "bold", design: "rounded" }),
                    foregroundStyle(color.text),
                    ...digits(percent, false),
                  ]}
                >
                  {percent + "%"}
                </Text>
              }
            >
              <Text>Session</Text>
            </Gauge>
            <VStack
              alignment="leading"
              spacing={2}
              modifiers={[frame({ width: compact ? 63 : 82, alignment: "leading" })]}
            >
              <Text
                modifiers={[
                  font({ textStyle: "footnote", weight: "bold", design: "rounded" }),
                  foregroundStyle(color.text),
                  ...digits(answers, false),
                ]}
              >{`${answers} ${compact && answers >= 100 ? "done" : "reviewed"}`}</Text>
              <Text
                modifiers={[
                  font({ textStyle: "footnote", weight: "semibold", design: "rounded" }),
                  foregroundStyle(color.muted),
                  ...digits(remaining, true),
                ]}
              >{`${remaining} left`}</Text>
            </VStack>
          </HStack>
          {names.map((name, i) => (
            <VStack
              key={name}
              spacing={0}
              modifiers={[
                frame({ maxWidth: Infinity }),
                accessibilityElement("ignore"),
                accessibilityLabel(`${counts[i]} ${name}`),
              ]}
            >
              <Text
                modifiers={[
                  font({
                    textStyle: compact ? "headline" : "title",
                    weight: "bold",
                    design: "rounded",
                  }),
                  kerning(-1),
                  foregroundStyle(phases[i]),
                  ...digits(counts[i], true),
                ]}
              >
                {compact ? counts[i].toString() : counts[i].toLocaleString()}
              </Text>
              <Text
                modifiers={[
                  font({ size: 10, weight: "bold", design: "rounded" }),
                  foregroundStyle(phases[i]),
                  lineLimit(1),
                  minimumScaleFactor(0.6),
                ]}
              >
                {name.toUpperCase()}
              </Text>
            </VStack>
          ))}
        </HStack>
      </Host>
    </Surface>
  );
}
