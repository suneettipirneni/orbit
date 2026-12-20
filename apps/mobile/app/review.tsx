import { deckLeaf } from "@orbit/contracts";
import { useHeaderHeight } from "expo-router/react-navigation";
import { handoffMessages, useReviewHandoff } from "@orbit/study-sync/react";
import { stackLayers } from "../src/review-swipe";
import { retainedAnswerNotice } from "@orbit/contracts/study-review";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useAsyncRead, type ReadResult } from "@orbit/react-hooks";
import { useEffect, Suspense, use, useState } from "react";
import { AccessibilityInfo, Platform, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeInDown, ReduceMotion, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { firstTurn, type Turn } from "../src/collection";
import { Button, LoadError, Skeleton, color, glassAvailable, s } from "../src/ui";
import { useReviewSession } from "../src/use-review-session";
import { ReviewMediaNotice } from "../src/review-media-notice";
import { ReviewCard } from "../src/review-card";
import { StudyStats } from "../src/study-stats";
import { StudyActions } from "../src/study-controls";
import { ReviewKeys } from "../src/review-keys";
import { OrbitPlanet } from "../src/artwork";

const celebrate = ZoomIn.springify()
  .damping(15)
  .stiffness(180)
  .withInitialValues({ transform: [{ scale: 0.72 }] })
  .reduceMotion(ReduceMotion.System);
const showActions = FadeInDown.duration(260)
  .withInitialValues({ opacity: 0.3, transform: [{ translateY: 14 }] })
  .reduceMotion(ReduceMotion.System);

interface ReviewParams {
  /** Deck name or path in the collection. */
  deck: string;
  /** Deck name used to resolve its path and artwork. */
  name: string;
  /** Identifier for the current session. */
  session?: string;
}

export function Review() {
  const params = useLocalSearchParams<{ [K in keyof ReviewParams]: ReviewParams[K] }>();
  return <StartReview key={params.session ?? params.deck} {...params} />;
}

type InitialTurn = Promise<ReadResult<Turn | null>>;
function openTurn([deck, session]: readonly [string, string | undefined]) {
  return firstTurn(deck, session);
}
export function StartReview({ deck, session, name }: ReviewParams) {
  const key = [deck, session] as const;
  const { source } = useAsyncRead(openTurn, key);
  return (
    <Suspense fallback={<ReviewLoading />}>
      <ReviewTurn deck={deck} name={name} initial={source} />
    </Suspense>
  );
}

interface ReviewTurnProps {
  /** Deck name or path in the collection. */
  deck: string;
  /** Deck name used to resolve its path and artwork. */
  name: string;
  /** Starting value before any local edits. */
  initial: InitialTurn;
}

function useSolidControls() {
  const [solid, setSolid] = useState(!glassAvailable);
  useEffect(() => {
    if (!glassAvailable) return;
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setSolid);
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setSolid);
    return () => sub.remove();
  }, []);

  return solid;
}

export function ReviewTurn({ deck, name, initial }: ReviewTurnProps) {
  const {
    turn,
    answers,
    retained,
    revealed,
    selected,
    focused,
    busy,
    error,
    change,
    remote,
    undo,
    canUndo,
    deferCard,
    showAnswer,
    rate,
    retry,
  } = useReviewSession(deck, use(initial));

  const header = useHeaderHeight();
  const { bottom, left, right } = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const safeWidth = width - left - right;
  const spacious = safeWidth >= 640 && height >= 530;
  const layers = stackLayers(turn?.remaining ?? 0);
  const step = height < 580 ? 2 : 3.5;
  const sideControls = Platform.OS === "ios" && !Platform.isPad && width > height;
  const compactRatings =
    sideControls || height < 700 || safeWidth <= 375 || (fontScale > 1.2 && safeWidth < 560);
  const short = sideControls || height < 500 || (fontScale > 1.6 && height < 660);

  const solid = useSolidControls();
  const mediaNotice = turn && !change && (
    <ReviewMediaNotice
      key={turn.id}
      face={turn.face}
      revealed={revealed}
      busy={busy}
      deferCard={deferCard}
    />
  );
  const stackDepth = step * layers.length;
  return (
    <>
      <Stack.Screen
        options={{
          title: (turn && deckLeaf(turn.deckName)) || name || "Study",
          scrollEdgeEffects: { top: "soft" },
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
          onPress={undo}
          disabled={!canUndo}
        />
      </Stack.Toolbar>
      {error ? (
        <LoadError error={error} retry={retry} />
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
          <View
            style={[
              s.page,
              {
                flex: 1,
                maxWidth: "100%",
                paddingTop: header + (short ? 4 : 8),
                paddingBottom: Math.max(bottom, 16),
                paddingLeft: 12 + left,
                paddingRight: 12 + right,
                gap: spacious && height >= 740 ? 16 : 10,
              },
            ]}
          >
            {!short && (
              <StudyStats
                solid={solid}
                counts={turn.counts}
                answers={answers}
                remaining={turn.remaining}
              />
            )}
            {/* Reserve the stack depth once so the rail and front face share both edges. */}
            <View
              style={{
                flex: 1,
                flexDirection: sideControls && !change ? "row" : "column",
                gap: 10,
              }}
            >
              <View style={{ flex: 1, marginBottom: stackDepth }}>
                <ReviewCard
                  key={turn.id}
                  layers={layers}
                  step={step}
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
              {!sideControls && mediaNotice}
              <Animated.View
                style={
                  sideControls && !change
                    ? { width: 64, marginBottom: stackDepth, justifyContent: "center" }
                    : !short && height > 520
                      ? {
                          width: "100%",
                          maxWidth: revealed ? 620 : 420,
                          alignSelf: "center",
                          minHeight: compactRatings ? 56 : 94,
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
                    <Button label={change.action} disabled={busy} press={retry} />
                  </View>
                ) : (
                  <StudyActions
                    compact={compactRatings}
                    vertical={sideControls}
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
            {sideControls && mediaNotice}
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
export function ReviewHandoffNotice() {
  const reason = useReviewHandoff();
  return (
    reason && (
      <Text accessibilityLiveRegion="polite" style={s.sub}>
        {handoffMessages[reason]}
      </Text>
    )
  );
}

export function ReviewLoading() {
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

export default Review;
