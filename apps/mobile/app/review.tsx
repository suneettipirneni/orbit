import { DeckMark } from "../src/deck-mark";
import { ratingFeedbackMs } from "@orbit/contracts/study-review";
import { Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useAsyncRead, useButtonAction, type ReadResult } from "@orbit/react-hooks";
import {
  Suspense,
  use,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useOptimistic,
  useState,
} from "react";
import { AccessibilityInfo, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  FadeInDown,
  ReduceMotion,
  useReducedMotion,
  ZoomIn,
} from "react-native-reanimated";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { db, message, firstTurn, nextTurn, type Grade, type Turn } from "../src/collection";
import { Button, Legend, LoadError, Skeleton, color, glassAvailable, s } from "../src/ui";
import { ReviewCard } from "../src/review-card";
import { StudyActions, StudyProgress } from "../src/study-controls";
import { OrbitPlanet, StudyBackdrop } from "../src/artwork";

const gradeImpact = {
  again: ImpactFeedbackStyle.Heavy,
  hard: ImpactFeedbackStyle.Rigid,
  good: ImpactFeedbackStyle.Light,
  easy: ImpactFeedbackStyle.Soft,
} satisfies Record<Grade, ImpactFeedbackStyle>;

const celebrate = ZoomIn.springify()
  .damping(15)
  .stiffness(180)
  .withInitialValues({ transform: [{ scale: 0.72 }] })
  .reduceMotion(ReduceMotion.System);
const showActions = FadeInDown.duration(260)
  .withInitialValues({ opacity: 0.3, transform: [{ translateY: 14 }] })
  .reduceMotion(ReduceMotion.System);

export default function Review() {
  const { deck, name, session } = useLocalSearchParams<{
    deck: string;
    name: string;
    session?: string;
  }>();
  return <StartReview key={session ?? deck} deck={deck} session={session} name={name} />;
}

type InitialTurn = Promise<ReadResult<Turn | null>>;
function openTurn({ deck, session }: { deck: string; session?: string }) {
  return firstTurn(deck, session);
}
function StartReview({ deck, session, name }: { deck: string; session?: string; name: string }) {
  const key = useMemo(() => ({ deck, session }), [deck, session]);
  const { source } = useAsyncRead(openTurn, key);
  return (
    <Suspense fallback={<ReviewLoading />}>
      <ReviewTurn deck={deck} name={name} initial={source} />
    </Suspense>
  );
}

function ReviewTurn({ deck, name, initial }: { deck: string; name: string; initial: InitialTurn }) {
  const ready = use(initial);
  const [turn, set] = useState(ready.data ?? null);
  const [revealed, reveal] = useState(false);
  const [answers, count] = useState(0);
  const [error, fail] = useState(ready.error ?? "");
  const { pending: busy, run } = useButtonAction();
  // A queued React transition can outlive the grade animation. Keep its
  // feedback attached to the exact presentation that was answered.
  const [rating, select] = useOptimistic<{ id: string; grade: Grade } | null>(null);
  const selected = rating && rating.id === turn?.id ? rating.grade : undefined;
  const reduceMotion = useReducedMotion();
  const activity = useId();
  const focused = useIsFocused();
  const remaining = turn?.remaining ?? 0;
  useEffect(() => {
    if (!busy || error) db.reviewActivity(activity, answers, focused && !error ? remaining : 0);
  }, [activity, answers, busy, error, focused, remaining]);
  useEffect(() => () => db.reviewActivity(activity, 0, 0), [activity]);
  const [solid, setSolid] = useState(!glassAvailable);

  const { bottom, left, right } = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const safeWidth = width - left - right;
  const spacious = safeWidth >= 640 && height >= 530;
  const twoRows = height > 520 && (safeWidth < 375 || (fontScale > 1.2 && safeWidth < 560));
  const short = height < 500 || (fontScale > 1.6 && height < 820);

  const present = useCallback((next: Turn | null) => {
    reveal(false);
    set(next);
    fail("");
  }, []);
  const load = () => nextTurn(deck).then(present);
  useEffect(() => {
    if (!glassAvailable) return;
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setSolid);
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setSolid);
    return () => sub.remove();
  }, []);
  function rate(grade?: Grade) {
    run(async (signal) => {
      try {
        if (grade && turn) {
          // Acknowledge the accepted rating without delaying or failing the grade.
          void impactAsync(gradeImpact[grade]).catch(() => {});
          if (!reduceMotion) select({ id: turn.id, grade });
          // Save immediately, but let rating feedback finish before nextTurn
          // issues another card and starts its timer.
          await Promise.all([
            db.grade(turn.id, grade),
            reduceMotion
              ? undefined
              : new Promise<void>((resolve) => setTimeout(resolve, ratingFeedbackMs)),
          ]);
          if (signal.aborted) return;
          count((n) => n + 1);
        } else if (!grade && answers > 0) {
          await db.undo();
          if (signal.aborted) return;
          count((n) => n - 1);
        }
        if (!signal.aborted) await load();
      } catch (e) {
        fail(message(e));
      }
    });
  }
  return (
    <>
      <Stack.Screen
        options={{
          title: name,
          headerStyle: { backgroundColor: color.canvas },
          headerTitle: () => (
            <View style={[s.row, { gap: 9, maxWidth: width * 0.53 }]}>
              <DeckMark name={turn?.deckName ?? name ?? ""} width={20} />
              <Text
                maxFontSizeMultiplier={1.4}
                style={[s.label, { flexShrink: 1 }]}
                numberOfLines={1}
              >
                {turn?.deckName.split("::").at(-1) ?? name}
              </Text>
            </View>
          ),
          headerTransparent: false,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="xmark"
          accessibilityLabel="End session"
          onPress={() => router.back()}
          disabled={busy}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="arrow.uturn.backward"
          accessibilityLabel="Undo rating"
          onPress={() => rate()}
          disabled={!answers || busy}
        />
      </Stack.Toolbar>
      {error ? (
        <LoadError error={error} retry={() => run(() => load().catch((e) => fail(message(e))))} />
      ) : turn ? (
        <View style={{ flex: 1, backgroundColor: color.canvas }}>
          {!solid && <StudyBackdrop name={turn.deckName} />}
          <View
            style={[
              s.page,
              {
                flex: 1,
                maxWidth: spacious ? 780 : 720,
                paddingBottom: Math.max(bottom, 16),
                paddingLeft: 18 + left,
                paddingRight: 18 + right,
                gap: spacious && height >= 740 ? 22 : 14,
              },
            ]}
          >
            {!short && (
              <View style={{ alignItems: "center", gap: 12 }}>
                <Legend counts={turn.counts} />
              </View>
            )}
            <View style={{ flex: 1, justifyContent: "center" }}>
              <View
                style={{
                  height: "100%",
                  maxHeight: short
                    ? undefined
                    : spacious
                      ? Math.min(height * 0.6, 540)
                      : Math.max(height * 0.55, 320),
                }}
              >
                <ReviewCard
                  key={turn.id}
                  turn={turn}
                  spacious={spacious}
                  solid={solid}
                  revealed={revealed}
                  enabled={revealed && focused && !busy}
                  selected={selected}
                  rate={rate}
                />
              </View>
            </View>
            {!short && <StudyProgress answers={answers} remaining={turn.remaining} />}
            <Animated.View
              style={
                !short && height > 520
                  ? {
                      width: "100%",
                      maxWidth: revealed ? 620 : 420,
                      alignSelf: "center",
                      minHeight: twoRows ? 146 : 94,
                      justifyContent: "center",
                    }
                  : undefined
              }
              key={revealed ? "ratings" : "reveal"}
              entering={showActions}
            >
              <StudyActions
                twoRows={twoRows}
                revealed={revealed}
                intervals={turn.intervals}
                busy={busy}
                selected={selected}
                reveal={() => reveal(true)}
                rate={rate}
              />
            </Animated.View>
          </View>
        </View>
      ) : (
        <View style={[s.screen, s.center]}>
          <Animated.View entering={answers > 0 ? celebrate : undefined}>
            <OrbitPlanet celebrate={answers > 0} />
          </Animated.View>
          <Text style={s.title}>All caught up</Text>
          <Text style={s.sub}>
            {answers === 1 ? "1 answer" : answers + " answers"} this session
          </Text>
          <Button label="Done" press={() => router.back()} />
        </View>
      )}
    </>
  );
}

function ReviewLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading review"
      accessibilityState={{ busy: true }}
      style={[s.screen, s.center]}
    >
      <Skeleton width="70%" height={24} />
      <Skeleton width="45%" height={20} />
    </View>
  );
}
