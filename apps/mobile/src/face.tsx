import { useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { ScrollView, Text, View, useColorScheme } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  LinearTransition,
  ReduceMotion,
  StretchInX,
} from "react-native-reanimated";
import { CardWebView } from "./card-web-view";
import type { Face } from "./collection";
import { answerFits } from "./review-swipe";
import { color, s } from "./ui";

const easeOut = Easing.out(Easing.cubic);
const moveQuestion = LinearTransition.duration(330)
  .easing(easeOut)
  .reduceMotion(ReduceMotion.System);
const showQuestion = FadeInDown.duration(300)
  .delay(50)
  .withInitialValues({ opacity: 0, transform: [{ translateY: 16 }] })
  .reduceMotion(ReduceMotion.System);
const drawDivider = StretchInX.duration(290)
  .delay(60)
  .easing(easeOut)
  .reduceMotion(ReduceMotion.System);
const revealAnswer = FadeInDown.duration(340)
  .delay(105)
  .easing(easeOut)
  .withInitialValues({ opacity: 0, transform: [{ translateY: 28 }] })
  .reduceMotion(ReduceMotion.System);

function plain(html: string) {
  const raw = html.replace(/<br\s*\/?>/gi, "\n");
  if (/<[^>]+>|\[sound:|&(?!(amp|lt|gt|nbsp|quot|#39);)/i.test(raw)) return;
  return raw
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .trim();
}

interface ReadingCardProps {
  /** Rendered side of the current card. */
  face: Face;
  /** Whether the answer has been shown. */
  revealed: boolean;
  /** Use condensed spacing when space is limited. */
  compact?: boolean;
  /** Use the layout with additional reading space. */
  spacious?: boolean;
  /** Requests the answer for the current card. */
  onReveal?: () => void;
  /** Handles the fits event. */
  onFits?: (fits: boolean) => void;
}

function useAnswerLayout(
  basic: boolean,
  revealed: boolean,
  padding: number,
  onFits: ReadingCardProps["onFits"],
) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [viewport, setViewport] = useState(0);
  const [answer, setAnswer] = useState<{ y: number; height: number }>();
  const fits = basic && revealed && answerFits(answer, viewport, padding);
  useLayoutEffect(() => {
    onFits?.(fits);

    if (revealed && answer && viewport && !fits)
      scroll.current?.scrollTo({ y: Math.max(0, answer.y - 24), animated: false });
  }, [revealed, answer, viewport, fits, onFits]);

  return { scroll, fits, setViewport, setAnswer };
}

function SideLabel({ answer = false }: { answer?: boolean }) {
  return (
    <View
      aria-hidden
      style={{
        alignSelf: "center",
        borderRadius: 7,
        marginBottom: 12,
        paddingHorizontal: 9,
        paddingVertical: 4,
        backgroundColor: answer ? color.selected : color.raised,
      }}
    >
      <Text style={[s.caption, { color: answer ? color.accent : color.muted, fontWeight: "600" }]}>
        {answer ? "Answer" : "Question"}
      </Text>
    </View>
  );
}

export function ReadingCard({
  face,
  revealed,
  compact = false,
  spacious = false,
  onFits,
  onReveal,
}: ReadingCardProps) {
  const dark = useColorScheme() === "dark";
  const padding = spacious ? 40 : 26;
  const parts = face.back.split(/<hr\s+id=["']?answer["']?\s*\/?>/i);
  const front = plain(face.front),
    back = parts.length === 2 ? plain(parts[1]) : undefined;
  const basic =
    front !== undefined &&
    back !== undefined &&
    parts[0].trim() === face.front.trim() &&
    face.css.includes("font-family: arial;");
  const { scroll, fits, setViewport, setAnswer } = useAnswerLayout(
    basic,
    revealed,
    padding,
    onFits,
  );
  if (basic && compact)
    return (
      <View style={{ gap: 16, minHeight: 100, justifyContent: "center", paddingVertical: 12 }}>
        <Text selectable style={[revealed ? s.body : s.heading, { textAlign: "center" }]}>
          {front}
        </Text>
        {revealed && (
          <>
            <View style={s.line} />
            <Text selectable style={[s.heading, { textAlign: "center" }]}>
              {back}
            </Text>
          </>
        )}
      </View>
    );
  if (basic)
    return (
      <ScrollView
        ref={scroll}
        scrollEnabled={!onFits || !fits}
        onLayout={({ nativeEvent }) => setViewport(nativeEvent.layout.height)}
        bounces={false}
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding,
          flexGrow: 1,
          justifyContent: "center",
          gap: 14,
        }}
      >
        <Animated.View entering={showQuestion} layout={moveQuestion}>
          <SideLabel />
          <Text
            accessibilityLabel={`Question, ${front}`}
            maxFontSizeMultiplier={2}
            selectable
            style={[
              s.title,
              {
                fontSize: spacious ? (revealed ? 24 : 34) : revealed ? 19 : 26,
                fontWeight: revealed ? "500" : "600",
                color: color.text,
                textAlign: "center",
              },
            ]}
          >
            {front}
          </Text>
        </Animated.View>
        {revealed && (
          <>
            <Animated.View entering={drawDivider} style={[s.line, { marginVertical: 6 }]} />
            <Animated.View
              entering={revealAnswer}
              onLayout={({ nativeEvent }) => setAnswer(nativeEvent.layout)}
            >
              <SideLabel answer />
              <Text
                accessibilityLabel={`Answer, ${back}`}
                maxFontSizeMultiplier={2}
                selectable
                style={[
                  s.title,
                  { textAlign: "center", fontWeight: "600" },
                  spacious && { fontSize: 34 },
                ]}
              >
                {back}
              </Text>
            </Animated.View>
          </>
        )}
      </ScrollView>
    );
  return (
    <Animated.View
      key={!compact && revealed ? "answer" : "face"}
      entering={!compact && revealed ? revealAnswer : undefined}
      style={compact ? { height: 260, borderRadius: 12, overflow: "hidden" } : { flex: 1 }}
    >
      <CardWebView face={face} revealed={revealed} dark={dark} onReveal={onReveal} />
    </Animated.View>
  );
}
