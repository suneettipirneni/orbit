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
  accessibilityLabel,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
  revealed,
  intervals,
  busy,
  rate,
  reveal,
}: {
  revealed: boolean;
  intervals: string[];
  busy: boolean;
  rate: (grade: Grade) => void;
  reveal: () => void;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const available = width - left - right;
  const rows =
    height > 520 && (available < 375 || (fontScale > 1.2 && available < 560)) ? [0, 2] : [0];
  const compact = height < 500 || rows.length > 1;
  const actions = rows.map((start) => (
    <HStack key={start} spacing={9}>
      {grades.slice(start, start + 4 / rows.length).map((grade, index) => {
        const i = start + index;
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
