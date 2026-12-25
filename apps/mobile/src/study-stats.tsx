import { Gauge, ScrollView, Host, HStack, Image, Text, VStack } from "@expo/ui/swift-ui";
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
  glassEffect,
  padding,
  background,
  clipShape,
  defaultScrollAnchorForRole,
  lineLimit,
  monospacedDigit,
  scaleEffect,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useReducedMotion } from "react-native-reanimated";
import { names, color, phases, glassAvailable } from "./ui";

const transition = Animation.easeOut({ duration: 0.25 });
const phaseIcons = ["sparkles", "book.fill", "arrow.triangle.2.circlepath"] as const;

interface StudyStatsProps {
  /** Use an opaque surface when transparency is unavailable. */
  solid: boolean;
  /** Totals grouped by category. */
  counts: number[];
  /** Number of answers in the current scope. */
  answers: number;
  /** Number of items still to process. */
  remaining: number;
}

export function StudyStats({ counts, answers, remaining, solid }: StudyStatsProps) {
  const glass = glassAvailable && !solid;
  const reduced = useReducedMotion();
  const progress = answers / Math.max(1, answers + remaining);
  const metrics = [
    { label: "Session", value: answers, icon: null, accent: color.accent },
    {
      label: "Remaining",
      value: remaining,
      icon: "rectangle.stack.fill" as const,
      accent: color.violet,
    },
    ...names.map((label, i) => ({
      label,
      value: counts[i],
      icon: phaseIcons[i],
      accent: phases[i],
    })),
  ];
  return (
    <Host matchContents={{ vertical: true }} style={{ marginHorizontal: -12 }}>
      <ScrollView
        axes="horizontal"
        showsIndicators={false}
        modifiers={[defaultScrollAnchorForRole("center", "alignment")]}
      >
        <HStack
          spacing={8}
          modifiers={[
            padding({ horizontal: 12, vertical: 5 }),
            dynamicTypeSize({ max: "xxLarge" }),
          ]}
        >
          {metrics.map(({ label, value, icon, accent }) => {
            const detail = icon
              ? `${value.toLocaleString()} ${value === 1 ? "card" : "cards"}`
              : `${value.toLocaleString()} reviewed`;
            return (
              <HStack
                key={label}
                spacing={9}
                modifiers={[
                  padding({ horizontal: 13, vertical: 9 }),
                  ...(glass
                    ? [
                        glassEffect({
                          glass: { variant: "regular" },
                          shape: "roundedRectangle",
                          cornerRadius: 13,
                        }),
                      ]
                    : [background(color.surface), clipShape("roundedRectangle", 13)]),
                  accessibilityElement("ignore"),
                  accessibilityLabel(`${label}, ${detail}`),
                ]}
              >
                {icon ? (
                  <Image
                    systemName={icon}
                    size={23}
                    color={accent}
                    modifiers={[frame({ width: 28, height: 28 })]}
                  />
                ) : (
                  <Gauge
                    value={progress}
                    modifiers={[
                      gaugeStyle("circularCapacity"),
                      tint(accent),
                      scaleEffect(0.48),
                      frame({ width: 28, height: 28 }),
                      ...(reduced ? [] : [animation(transition, progress)]),
                    ]}
                  >
                    <Text>Session</Text>
                  </Gauge>
                )}
                <VStack alignment="leading" spacing={0}>
                  <Text
                    modifiers={[
                      font({ textStyle: "subheadline" }),
                      foregroundStyle(color.muted),
                      lineLimit(1),
                    ]}
                  >
                    {label}
                  </Text>
                  <Text
                    modifiers={[
                      font({ textStyle: "subheadline", weight: "semibold", design: "rounded" }),
                      foregroundStyle(color.text),
                      monospacedDigit(),
                      lineLimit(1),
                      ...(reduced
                        ? []
                        : [
                            contentTransition("numericText", { countsDown: icon !== null }),
                            animation(transition, value),
                          ]),
                    ]}
                  >
                    {detail}
                  </Text>
                </VStack>
              </HStack>
            );
          })}
        </HStack>
      </ScrollView>
    </Host>
  );
}
