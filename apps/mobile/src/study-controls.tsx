import {
  Button,
  GlassEffectContainer,
  Host,
  HStack,
  Image,
  ProgressView,
  Text,
  VStack,
} from "@expo/ui/swift-ui";
import {
  Animation,
  animation,
  accessibilityLabel,
  scaleEffect,
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled,
  dynamicTypeSize,
  font,
  foregroundStyle,
  frame,
  progressViewStyle,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useWindowDimensions, View, Text as Caption } from "react-native";

import { ratingPressMs } from "@orbit/contracts/study-review";
import { grades, type Grade } from "./collection";
import { color, glassAvailable, gradeColors, s } from "./ui";

const symbols = ["arrow.counterclockwise", "minus", "checkmark", "chevron.up.2"] as const;

export function StudyProgress({ answers, remaining }: { answers: number; remaining: number }) {
  return (
    <View
      accessible
      accessibilityLabel={answers + " reviewed, " + remaining + " remaining"}
      style={s.row}
    >
      <Caption maxFontSizeMultiplier={1.3} style={s.caption}>
        {answers} reviewed
      </Caption>
      <Host style={{ flex: 1, height: 12 }} alignment="center">
        <ProgressView
          value={answers / (answers + remaining)}
          modifiers={[progressViewStyle("linear"), tint(color.blue)]}
        />
      </Host>
      <Caption maxFontSizeMultiplier={1.3} style={s.caption}>
        {remaining} remaining
      </Caption>
    </View>
  );
}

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
        const name = grade[0].toUpperCase() + grade.slice(1);
        return (
          <Button
            key={grade}
            onPress={() => rate(grade)}
            modifiers={[
              buttonStyle(glassAvailable ? "glass" : "bordered"),
              buttonBorderShape("roundedRectangle", 24),
              controlSize("small"),
              disabled(busy),
              ...(chosen ? [tint(gradeColors[i])] : []),
              scaleEffect(chosen ? 0.95 : 1),
              animation(Animation.easeOut({ duration: ratingPressMs / 1000 }), chosen),
              accessibilityLabel(name + ", " + intervals[i]),
            ]}
          >
            <VStack
              spacing={4}
              modifiers={[frame({ maxWidth: Infinity, minHeight: compact ? 58 : 82 })]}
            >
              {!compact && (
                <Image
                  systemName={symbols[i]}
                  size={19}
                  color={gradeColors[i]}
                  modifiers={[frame({ width: 23, height: 23 })]}
                />
              )}
              <Text
                modifiers={[
                  font({ textStyle: "subheadline", weight: "semibold" }),
                  foregroundStyle(compact ? gradeColors[i] : "primary"),
                ]}
              >
                {name}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: "footnote", weight: "medium" }),
                  foregroundStyle(color.muted),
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
              font({ textStyle: "headline" }),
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
