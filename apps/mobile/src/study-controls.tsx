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

import { ratingPressMs } from "@orbit/contracts/study-review";
import { grades, type Grade } from "./collection";
import { swipeDirections } from "./review-swipe";
import { color, glassAvailable, reviewTints } from "./ui";

interface StudyActionsProps {
  /** Use condensed spacing when space is limited. */
  compact: boolean;
  /** Arrange items along the vertical axis. */
  vertical: boolean;
  /** Whether the answer has been shown. */
  revealed: boolean;
  /** Intervals included in this study actions. */
  intervals: string[];
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Current selection in the study actions. */
  selected?: Grade;
  /** Applies the selected grade to the card. */
  rate: (grade: Grade) => void;
  /** Shows the answer for the current card. */
  reveal: () => void;
}

export function StudyActions({
  compact,
  vertical,
  revealed,
  intervals,
  busy,
  selected,
  rate,
  reveal,
}: StudyActionsProps) {
  const Stack = vertical ? VStack : HStack;
  const actions = (
    <Stack spacing={vertical ? 6 : 9}>
      {grades.map((grade, i) => {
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
                frame(
                  vertical
                    ? { maxWidth: Infinity, maxHeight: Infinity }
                    : { maxWidth: Infinity, minHeight: compact ? 44 : 82 },
                ),
                shadow({ radius: 1, y: 0.5, color: "#1921384D" }),
              ]}
            >
              <Image
                systemName={icon}
                size={compact ? 23 : 19}
                color="#ffffff"
                modifiers={[frame({ width: 23, height: 23 })]}
              />
              {!compact && (
                <>
                  <Text
                    modifiers={[
                      font({ textStyle: "subheadline", design: "rounded", weight: "bold" }),
                      foregroundStyle("#ffffff"),
                    ]}
                  >
                    {name}
                  </Text>
                  <Text
                    modifiers={[
                      font({ textStyle: "footnote", design: "rounded", weight: "semibold" }),
                      foregroundStyle("#ffffff"),
                    ]}
                  >
                    {intervals[i]}
                  </Text>
                </>
              )}
            </VStack>
          </Button>
        );
      })}
    </Stack>
  );
  return (
    <Host
      matchContents={vertical ? false : { vertical: true }}
      style={vertical ? { flex: 1 } : { width: "100%" }}
      modifiers={[dynamicTypeSize({ max: "xLarge" })]}
    >
      {revealed ? (
        <GlassEffectContainer spacing={6}>{actions}</GlassEffectContainer>
      ) : (
        <Button
          onPress={reveal}
          modifiers={[
            buttonStyle(glassAvailable ? "glassProminent" : "borderedProminent"),
            controlSize(vertical ? "small" : "large"),
            ...(vertical ? [buttonBorderShape("roundedRectangle", 24)] : []),
            accessibilityLabel("Show answer"),
            tint(color.action),
            disabled(busy),
          ]}
        >
          {vertical ? (
            <Image
              systemName="eye.fill"
              color="#ffffff"
              size={23}
              modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity })]}
            />
          ) : (
            <Text
              modifiers={[
                font({ textStyle: "headline", design: "rounded", weight: "bold" }),
                foregroundStyle("#ffffff"),
                frame({ maxWidth: Infinity, minHeight: 26 }),
              ]}
            >
              Show answer
            </Text>
          )}
        </Button>
      )}
    </Host>
  );
}
