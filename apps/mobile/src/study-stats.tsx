import { Host, HStack, Image, ProgressView, Text, VStack } from "@expo/ui/swift-ui";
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
  layoutPriority,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  progressViewStyle,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useWindowDimensions } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { color, names, phases } from "./ui";

const transition = Animation.easeOut({ duration: 0.25 });
const symbols = ["sparkles", "book.fill", "arrow.triangle.2.circlepath"] as const;

function digits(value: number, reduced: boolean, countsDown: boolean) {
  return reduced
    ? []
    : [contentTransition("numericText", { countsDown }), animation(transition, value)];
}

export function StudyPhases({ counts }: { counts: number[] }) {
  const reduced = useReducedMotion();
  const { height, width } = useWindowDimensions();
  const compact = height < 740 || width < 375 || counts.some((value) => value >= 1000);
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <HStack alignment="bottom" spacing={6} modifiers={[dynamicTypeSize({ max: "xxLarge" })]}>
        {names.map((name, i) => (
          <VStack
            key={name}
            spacing={1}
            modifiers={[
              frame({ maxWidth: Infinity }),
              accessibilityElement("ignore"),
              accessibilityLabel(`${counts[i]} ${name}`),
            ]}
          >
            <HStack spacing={5}>
              <Image
                systemName={symbols[i]}
                color={phases[i]}
                size={compact ? 14 : 17}
                modifiers={[frame({ width: compact ? 18 : 22 })]}
              />
              <Text
                modifiers={[
                  font({
                    textStyle: compact ? "title3" : "title",
                    weight: "heavy",
                    design: "rounded",
                  }),
                  foregroundStyle(phases[i]),
                  monospacedDigit(),
                  lineLimit(1),
                  minimumScaleFactor(0.5),
                  ...digits(counts[i], reduced, true),
                ]}
              >
                {counts[i].toLocaleString()}
              </Text>
            </HStack>
            <Text
              modifiers={[
                font({ textStyle: "caption", weight: "semibold", design: "rounded" }),
                foregroundStyle(color.muted),

                lineLimit(1),
                minimumScaleFactor(0.75),
              ]}
            >
              {name}
            </Text>
          </VStack>
        ))}
      </HStack>
    </Host>
  );
}

export function StudyProgress({ answers, remaining }: { answers: number; remaining: number }) {
  const reduced = useReducedMotion();
  const progress = answers / Math.max(1, answers + remaining);
  const stat = (value: number, label: "reviewed" | "remaining") => (
    <Text
      modifiers={[
        font({ textStyle: "footnote", design: "rounded", weight: "semibold" }),
        foregroundStyle(color.muted),
        monospacedDigit(),
        lineLimit(1),
        minimumScaleFactor(0.75),
        layoutPriority(1),
        ...digits(value, reduced, label === "remaining"),
      ]}
    >
      {`${value} ${label}`}
    </Text>
  );
  return (
    <Host matchContents={{ vertical: true }} style={{ width: "100%" }}>
      <HStack
        spacing={12}
        modifiers={[
          dynamicTypeSize({ max: "xxLarge" }),
          accessibilityElement("ignore"),
          accessibilityLabel(`${answers} reviewed, ${remaining} remaining`),
        ]}
      >
        {stat(answers, "reviewed")}
        <ProgressView
          value={progress}
          modifiers={[
            progressViewStyle("linear"),
            tint(color.green),
            ...(!reduced ? [animation(transition, progress)] : []),
          ]}
        />
        {stat(remaining, "remaining")}
      </HStack>
    </Host>
  );
}
