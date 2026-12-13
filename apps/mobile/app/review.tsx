import { Stack, router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeInDown, FadeInRight, ReduceMotion } from "react-native-reanimated";
import { selectionAsync } from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { db, message, type Grade, type Turn } from "../src/collection";
import { Button, Legend, Pending, color, glassAvailable, s } from "../src/ui";
import { ReadingCard } from "../src/face";
import { GlassView } from "expo-glass-effect";
import { StudyActions, StudyProgress } from "../src/study-controls";
import { Cover, OrbitPlanet, StudyBackdrop } from "../src/artwork";

const deal = FadeInRight.duration(220)
  .withInitialValues({ opacity: 0.45, transform: [{ translateX: 26 }] })
  .reduceMotion(ReduceMotion.System);
const showRatings = FadeInDown.duration(180)
  .withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] })
  .reduceMotion(ReduceMotion.System);

export default function Review() {
  const { deck, name } = useLocalSearchParams<{ deck: string; name: string }>();
  const [turn, set] = useState<Turn | null>();
  const [revealed, reveal] = useState(false);
  const [answers, count] = useState(0);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [solid, setSolid] = useState(!glassAvailable);
  const lock = useRef(false);
  const { bottom } = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const short = height < 500 || fontScale > 1.6;
  const load = useCallback(
    () =>
      db.next(deck).then((raw) => {
        const next: Turn | null = JSON.parse(raw);
        reveal(false);
        set(next);
        fail("");
      }),
    [deck],
  );
  useEffect(() => {
    if (!glassAvailable) return;
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setSolid);
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setSolid);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    void load().catch((e) => fail(message(e)));
  }, [load]);
  async function rate(grade?: Grade) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      if (grade && turn) {
        await db.grade(turn.id, grade);
        count((n) => n + 1);
        void selectionAsync();
      } else if (!grade && answers > 0) {
        await db.undo();
        count((n) => n - 1);
      }
      await load();
    } catch (e) {
      fail(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Stack.Screen
        options={{
          title: name,
          headerStyle: { backgroundColor: color.canvas },
          headerTitle: () => (
            <View style={[s.row, { gap: 9, maxWidth: width * 0.53 }]}>
              <Cover name={turn?.deckName ?? name ?? ""} width={20} />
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
      {turn === undefined || error ? (
        <Pending error={error} retry={() => load().catch((e) => fail(message(e)))} />
      ) : turn ? (
        <View style={{ flex: 1, backgroundColor: color.canvas }}>
          {!solid && <StudyBackdrop name={turn.deckName} />}
          <View style={[s.page, { flex: 1, paddingBottom: Math.max(bottom, 16), gap: 14 }]}>
            {!short && (
              <View style={{ alignItems: "center", gap: 12 }}>
                <Legend counts={turn.counts} />
              </View>
            )}
            <View style={{ flex: 1, justifyContent: "center" }}>
              <Animated.View
                key={turn.id}
                entering={deal}
                style={{
                  height: "100%",
                  maxHeight: short ? undefined : Math.max(height * 0.55, 320),
                }}
              >
                <View style={{ flex: 1 }}>
                  {!solid ? (
                    <GlassView
                      glassEffectStyle="regular"
                      style={{ position: "absolute", inset: 0, borderRadius: 32 }}
                      pointerEvents="none"
                    />
                  ) : (
                    <View style={[s.panel, { position: "absolute", inset: 0, borderRadius: 32 }]} />
                  )}
                  <View
                    style={{
                      flex: 1,
                      overflow: "hidden",
                      borderRadius: 32,
                      borderCurve: "continuous",
                    }}
                  >
                    <ReadingCard face={turn.face} revealed={revealed} />
                  </View>
                </View>
              </Animated.View>
            </View>
            {!short && <StudyProgress answers={answers} remaining={turn.remaining} />}
            <Animated.View
              style={
                !short && width >= 375 && fontScale <= 1.2
                  ? { minHeight: 94, justifyContent: "center" }
                  : undefined
              }
              key={revealed ? "ratings" : "reveal"}
              entering={revealed ? showRatings : undefined}
            >
              <StudyActions
                revealed={revealed}
                intervals={turn.intervals}
                busy={busy}
                reveal={() => reveal(true)}
                rate={rate}
              />
            </Animated.View>
          </View>
        </View>
      ) : (
        <View style={[s.screen, s.center]}>
          <OrbitPlanet celebrate={answers > 0} />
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
