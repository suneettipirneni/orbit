import { useWatchReview } from "../src/use-watch-review";
import { useHeaderHeight } from "expo-router/react-navigation";
import { usePreference } from "../src/preferences";
import { DeckMark } from "../src/deck-mark";
import { handoffMessages, useReviewHandoff } from "@orbit/study-sync/react";
import { maxFlightMs } from "../src/review-swipe";
import { retainedAnswerNotice, submitGrade } from "@orbit/contracts/study-review";
import { Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useAsyncRead, useButtonAction, type ReadResult } from "@orbit/react-hooks";
import { useMutation } from "@orbit/sync-client/react";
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
import { AccessibilityInfo, Platform, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  FadeInDown,
  ReduceMotion,
  useReducedMotion,
  ZoomIn,
} from "react-native-reanimated";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  db,
  reviewer,
  message,
  firstTurn,
  nextTurn,
  type Grade,
  type Turn,
} from "../src/collection";
import { Button, PhaseTotals, LoadError, Skeleton, color, glassAvailable, s } from "../src/ui";
import { useReviewChanges, type ReviewProgress } from "../src/use-review-changes";
import { reviewSteps } from "../src/review-steps";
import { reviewWrite } from "../src/review-write";
import { ReviewMediaNotice } from "../src/review-media-notice";
import { ReviewCard } from "../src/review-card";
import { StudyActions, StudyProgress } from "../src/study-controls";
import { ReviewKeys } from "../src/review-keys";
import { ReviewMesh } from "../src/review-mesh";
import { OrbitPlanet } from "../src/artwork";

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
  const activity = useId();
  const session = ready.data?.id ?? activity;
  const answer = useMutation(
    ({ id, grade }: { id: string; grade: Grade }) =>
      submitGrade(
        id,
        (ticket) => reviewer.grade(ticket, grade, session),
        (ticket) => reviewer.gradeResult(ticket, grade, session),
      ),
    {
      id: turn?.id,
      ...reviewWrite,
    },
  );
  const [revealed, reveal] = useState(false);
  const [answers, count] = useState(0);
  const [ratings, setRatings] = useState<Grade[]>([]);
  const [retained, setRetained] = useState(0);
  const [receipts, setReceipts] = useState<number[]>([]);
  const bury = useMutation((id: string) => reviewer.buryReview(id), reviewWrite);
  const undoRating = useMutation((step: number) => reviewer.undoReview(step), reviewWrite);
  const [error, fail] = useState(ready.error ?? "");
  const { pending: busy, run } = useButtonAction();
  // A queued React transition can outlive the grade animation. Keep its
  // feedback attached to the exact presentation that was answered.
  const [rating, select] = useOptimistic<{ id: string; grade: Grade } | null>(null);
  const selected = rating && rating.id === turn?.id ? rating.grade : undefined;
  const haptics = usePreference("haptics");
  const reduceMotion = useReducedMotion();
  const focused = useIsFocused();
  const remaining = turn?.remaining ?? 0;
  useEffect(() => {
    if (!busy || error) db.reviewActivity(activity, answers, focused && !error ? remaining : 0);
  }, [activity, answers, busy, error, focused, remaining]);
  useEffect(() => () => db.reviewActivity(activity, 0, 0), [activity]);
  const [solid, setSolid] = useState(!glassAvailable);

  const header = useHeaderHeight();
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
  const retain = useCallback((steps: number[], progress?: ReviewProgress) => {
    if (progress) {
      count(progress.answers);
      setRatings((local) =>
        local.length > progress.answers ? local.slice(0, progress.answers) : local,
      );
      setRetained(progress.retainedAnswers);
    }
    setReceipts((local) => reviewSteps(local, steps, "refresh"));
  }, []);
  const change = useReviewChanges(
    deck,
    session,
    turn,
    focused && !busy,
    present,
    set,
    retain,
    fail,
  );
  const latest = receipts[0];
  // A Home Screen action has already committed on the collection actor.
  // Adopt the issued turn directly so returning to Orbit preserves its timer.
  useEffect(() => {
    const listener = db.addListener("onHomeReview", (event) => {
      if (event.activity !== activity) return;
      const { action, steps, page } = event;
      if (action === "reveal") return reveal(true);
      if (action === "error") return fail("This review changed. Reload the current card.");
      count((n) => n + 1);
      setRatings((local) => [action, ...local]);
      setReceipts((local) => reviewSteps(local, steps, "grade"));
      if (!page) return fail("Rating saved. Reload to continue studying.");
      const next: Turn | undefined = JSON.parse(page).turn;
      if (next) next.face.media = db.studyMedia;
      present(next ?? null);
    });
    return () => {
      listener.remove();
      db.homeReview(activity, null);
    };
  }, [activity, present]);
  useEffect(() => {
    if (!focused || !turn || error || change || busy) {
      db.homeReview(activity, null);
      return;
    }
    const { front, back, css } = turn.face;
    db.homeReview(
      activity,
      JSON.stringify({
        session,
        deck,
        reviewed: answers,
        revealed,
        turn: {
          id: turn.id,
          remaining: turn.remaining,
          intervals: turn.intervals,
          face:
            front.length + back.length + css.length <= 2_000_000 ? { front, back, css } : undefined,
        },
      }),
    );
  }, [activity, session, deck, answers, turn, revealed, focused, error, change, busy]);
  const load = () => nextTurn(deck).then(present);
  useEffect(() => {
    if (!glassAvailable) return;
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setSolid);
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setSolid);
    return () => sub.remove();
  }, []);
  function deferCard() {
    if (!turn || change) return;
    run(async (signal) => {
      try {
        await bury.run(turn.id);
        if (signal.aborted) return;
        // Anki's newest undo item is now a burial. Hiding Undo rating
        // prevents it from targeting an older answer across that boundary.
        setReceipts([]);
        await load();
      } catch (e) {
        fail(message(e));
      }
    });
  }
  function showAnswer() {
    if (!focused || busy || change || revealed) return;
    reveal(true);
    if (haptics) void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
  }
  function rate(grade?: Grade) {
    if (change) return;
    run(async (signal) => {
      try {
        if (grade && turn) {
          // Acknowledge the accepted rating without delaying or failing the grade.
          if (haptics) void impactAsync(gradeImpact[grade]).catch(() => {});
          if (!reduceMotion) select({ id: turn.id, grade });
          // Save immediately, but let rating feedback finish before nextTurn
          // issues another card and starts its timer.
          const [steps] = await Promise.all([
            answer.run({ id: turn.id, grade }),
            reduceMotion
              ? undefined
              : new Promise<void>((resolve) => setTimeout(resolve, maxFlightMs)),
          ]);
          if (signal.aborted) return;
          count((n) => n + 1);
          setRatings((local) => [grade, ...local]);
          setReceipts((local) => reviewSteps(local, steps, "grade"));
        } else if (!grade && latest) {
          await undoRating.run(latest);
          if (signal.aborted) return;
          count((n) => n - 1);
          setRatings((local) => local.slice(1));
          setReceipts((local) => local.filter((step) => step !== latest));
        }
        if (!signal.aborted) await load();
      } catch (e) {
        fail(message(e));
      }
    });
  }
  const remote = useWatchReview(
    focused && !error ? (turn?.id ?? null) : null,
    revealed,
    busy || !!change,
    showAnswer,
    rate,
  );
  return (
    <>
      <Stack.Screen
        options={{
          title: name,
          scrollEdgeEffects: { top: "soft" },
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
          headerTransparent: true,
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
        {Platform.OS === "ios" && Platform.isPad && turn && (
          <Stack.Toolbar.Button
            icon={remote.nearby ? "applewatch.radiowaves.left.and.right" : "applewatch"}
            accessibilityLabel={
              remote.nearby ? "Stop Apple Watch Remote" : "Enable Apple Watch Remote"
            }
            onPress={remote.toggle}
          />
        )}
        <Stack.Toolbar.Button
          icon="arrow.uturn.backward"
          accessibilityLabel="Undo rating"
          onPress={() => rate()}
          disabled={!latest || busy || !!change}
        />
      </Stack.Toolbar>
      {error ? (
        <LoadError error={error} retry={() => run(() => load().catch((e) => fail(message(e))))} />
      ) : turn ? (
        <View style={{ flex: 1, backgroundColor: color.canvas }}>
          {focused && (
            <ReviewKeys
              id={turn.id}
              revealed={revealed}
              enabled={!busy && !change}
              reveal={showAnswer}
              rate={rate}
            />
          )}
          {!solid && <ReviewMesh ratings={ratings} active={focused} />}
          <View
            style={[
              s.page,
              {
                flex: 1,
                maxWidth: spacious ? 780 : 720,
                paddingTop: header + (short ? 4 : 14),
                paddingBottom: Math.max(bottom, 16),
                paddingLeft: 18 + left,
                paddingRight: 18 + right,
                gap: spacious && height >= 740 ? 22 : 14,
              },
            ]}
          >
            {!short && (
              <View style={{ width: "100%", maxWidth: 380, alignSelf: "center" }}>
                <PhaseTotals counts={turn.counts} />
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
                  enabled={focused && !busy && !change}
                  reveal={showAnswer}
                  selected={selected}
                  rate={rate}
                />
              </View>
            </View>
            {!change && (
              <ReviewMediaNotice
                key={turn.id}
                face={turn.face}
                revealed={revealed}
                busy={busy}
                deferCard={deferCard}
              />
            )}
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
              {change ? (
                <View style={{ gap: 8 }}>
                  <Text accessibilityRole="alert" style={[s.sub, { textAlign: "center" }]}>
                    {change.message}
                  </Text>
                  <Button
                    label={change.action}
                    disabled={busy}
                    press={() => run(() => load().catch((e) => fail(message(e))))}
                  />
                </View>
              ) : (
                <StudyActions
                  twoRows={twoRows}
                  revealed={revealed}
                  intervals={turn.intervals}
                  busy={busy}
                  selected={selected}
                  reveal={showAnswer}
                  rate={rate}
                />
              )}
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
          {retained > 0 && <Text style={s.sub}>{retainedAnswerNotice(retained)}</Text>}
          <ReviewHandoffNotice />
          <Button label="Done" press={() => router.back()} />
        </View>
      )}
    </>
  );
}

// Mount this subscription only once the queue ends. The active card
// does not need to render again when an upload is acknowledged.
function ReviewHandoffNotice() {
  const reason = useReviewHandoff();
  return (
    reason && (
      <Text accessibilityLiveRegion="polite" style={s.sub}>
        {handoffMessages[reason]}
      </Text>
    )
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
