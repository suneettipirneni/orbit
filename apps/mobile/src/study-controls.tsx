import { Button, GlassEffectContainer, Host, HStack, Image, Text, VStack } from "@expo/ui/swift-ui";
import {
  Animation,
  animation,
  accessibilityLabel,
  scaleEffect,
  shadow,
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled,
  dynamicTypeSize,
  font,
  foregroundStyle,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useWindowDimensions } from "react-native";

import { ratingPressMs } from "@orbit/contracts/study-review";
import { grades, type Grade } from "./collection";
import { swipeDirections } from "./review-swipe";
import { color, glassAvailable, reviewTints } from "./ui";

export function StudyActions({
  twoRows,
  revealed,
  intervals,
  busy,
  selected,
  rate,
  reveal,
}: {
  twoRows: boolean;
  revealed: boolean;
  intervals: string[];
  busy: boolean;
  selected?: Grade;
  rate: (grade: Grade) => void;
  reveal: () => void;
}) {
  const { height } = useWindowDimensions();
  const rows = twoRows ? [0, 2] : [0];
  const compact = height < 500 || rows.length > 1;
  const actions = rows.map((start) => (
    <HStack key={start} spacing={9}>
      {grades.slice(start, start + 4 / rows.length).map((grade, index) => {
        const i = start + index;
        const chosen = selected === grade;
        const { label: name, icon } = swipeDirections[grade];
        return (
          <Button
            key={grade}
            onPress={() => rate(grade)}
            modifiers={[
              buttonStyle(glassAvailable ? "glassProminent" : "borderedProminent"),
              buttonBorderShape("roundedRectangle", 24),
              controlSize("small"),
              disabled(busy),
              tint(reviewTints[grade]),
              scaleEffect(chosen ? 0.95 : 1),
              animation(Animation.easeOut({ duration: ratingPressMs / 1000 }), chosen),
              accessibilityLabel(name + ", " + intervals[i]),
            ]}
          >
            <VStack
              spacing={4}
              modifiers={[
                frame({ maxWidth: Infinity, minHeight: compact ? 58 : 82 }),
                shadow({ radius: 1, y: 0.5, color: "#1921384D" }),
              ]}
            >
              {!compact && (
                <Image
                  systemName={icon}
                  size={19}
                  color="#ffffff"
                  modifiers={[frame({ width: 23, height: 23 })]}
                />
              )}
              <HStack spacing={5}>
                {compact && <Image systemName={icon} size={17} color="#ffffff" />}
                <Text
                  modifiers={[
                    font({ textStyle: "subheadline", design: "rounded", weight: "bold" }),
                    foregroundStyle("#ffffff"),
                  ]}
                >
                  {name}
                </Text>
              </HStack>
              <Text
                modifiers={[
                  font({ textStyle: "footnote", design: "rounded", weight: "semibold" }),
                  foregroundStyle("#ffffff"),
                ]}
              >
                {intervals[i]}
              </Text>
            </VStack>
          </Button>
        );
      })}
    </HStack>
  ));
  return (
    <Host
      matchContents={{ vertical: true }}
      style={{ width: "100%" }}
      modifiers={[dynamicTypeSize({ max: rows.length === 1 ? "xLarge" : "accessibility1" })]}
    >
      {revealed ? (
        <GlassEffectContainer spacing={6}>
          <VStack spacing={9}>{actions}</VStack>
        </GlassEffectContainer>
      ) : (
        <Button
          onPress={reveal}
          modifiers={[
            buttonStyle(glassAvailable ? "glassProminent" : "borderedProminent"),
            controlSize("large"),
            tint(color.action),
            disabled(busy),
          ]}
        >
          <Text
            modifiers={[
              font({ textStyle: "headline", design: "rounded", weight: "bold" }),
              foregroundStyle("#ffffff"),
              frame({ maxWidth: Infinity, minHeight: 26 }),
            ]}
          >
            Show answer
          </Text>
        </Button>
      )}
    </Host>
  );
}
