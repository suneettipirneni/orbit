import { useStudyLayout } from "./layout";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Svg, Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { Cover, OrbitPlanet } from "./artwork";
import { coverColors } from "./cover-art";
import { beginStudy, cards, due, sum, type Deck, type Library } from "./collection";
import {
  Week,
  CardHeader,
  cardInset,
  pageInset,
  Counts,
  Button,
  Icon,
  Legend,
  PhaseBar,
  color,
  phaseCounts,
  s,
} from "./ui";

export function study(deck: Deck) {
  const session = beginStudy(deck.deckId);
  if (!session) return;
  router.push({
    pathname: "/review",
    params: { deck: deck.deckId, name: deck.name, session },
  });
}

function Glow({ name, art }: { name: string; art: Deck["art"] }) {
  const [color] = coverColors(name, art);
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", width: 370, height: 310, top: -95, left: -130 }}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="halo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={color} stopOpacity={0.35} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#halo)" />
      </Svg>
    </View>
  );
}

export function PlanetPair() {
  return (
    <View style={[s.row, { gap: 0, justifyContent: "center" }]} accessible={false}>
      <View style={{ transform: [{ rotate: "-14deg" }] }}>
        <Cover name="Geology" width={49} />
      </View>
      <OrbitPlanet />
      <View style={{ transform: [{ rotate: "10deg" }] }}>
        <Cover name="Archive" width={49} />
      </View>
    </View>
  );
}

export function Session({
  deck,
  path: explicitPath,
  detail = false,
}: {
  deck: Deck;
  path?: string;
  detail?: boolean;
}) {
  const path = explicitPath ?? deck.name;
  const ready = due(deck);
  const { fontScale, width } = useWindowDimensions();
  const [pane, measure] = useState(0);
  const room = pane || width - pageInset * 2;
  const { pad } = useStudyLayout();
  const wide = room >= (pad ? 370 : 440);
  const sideBySide = pad && room >= 630 && fontScale <= 1.2;
  const start = ready > 0 && (
    <Button inline icon="play.fill" label="Start studying" press={() => study(deck)} />
  );
  const stack = fontScale > 1.4 || room < 320;
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ gap: 18, flexGrow: detail ? 0 : 1 }}
    >
      <View
        style={[
          s.row,
          s.panel,
          { padding: wide ? 24 : cardInset, gap: wide ? 24 : 18, flexGrow: detail ? 0 : 1 },
          stack && { flexDirection: "column", alignItems: "flex-start" },
        ]}
      >
        <Glow name={path} art={deck.art ?? deck.inheritedArt} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit deck cover"
          onPress={() =>
            router.push({ pathname: "/deck-name", params: { id: deck.deckId, path, cover: "1" } })
          }
        >
          <Cover
            name={path}
            art={deck.art ?? deck.inheritedArt}
            width={stack ? 56 : wide ? (room >= 440 ? 110 : 88) : 74}
          />
          <View
            style={{
              position: "absolute",
              right: 0,
              bottom: 0,
              backgroundColor: color.surface,
              borderRadius: 14,
              padding: 5,
            }}
          >
            <Icon name="pencil" tint={color.text} size={14} />
          </View>
        </Pressable>
        <View
          style={[
            { flexShrink: 1, maxWidth: "100%", gap: 4, alignItems: "flex-start" },
            sideBySide && { flex: 1 },
          ]}
        >
          <Text maxFontSizeMultiplier={2} style={s.sub}>
            {detail ? cards(deck.totalIncludingChildren) + " total" : "Up next  ·  " + cards(ready)}
          </Text>
          <Text
            maxFontSizeMultiplier={2}
            style={[s.title, wide && { fontSize: room >= 440 ? 32 : 28 }]}
          >
            {pad && detail ? cards(ready) + " ready" : deck.name}
          </Text>
          {start && !sideBySide && <View style={{ marginTop: 8, maxWidth: "100%" }}>{start}</View>}
          {!start && (
            <Text maxFontSizeMultiplier={2} style={s.sub}>
              {deck.totalIncludingChildren ? "All caught up" : "No cards yet"}
            </Text>
          )}
        </View>
        {sideBySide && start}
      </View>
      {detail && (
        <View style={[s.panel, s.pad]}>
          <CardHeader title="Available today">
            <Text style={s.label}>{ready}</Text>
          </CardHeader>
          <PhaseBar counts={phaseCounts(deck)} total={deck.totalIncludingChildren} />
          <Counts deck={deck} />
        </View>
      )}
    </View>
  );
}

export function Today({ data, expanded }: { data: Library; expanded?: boolean }) {
  const { fontScale } = useWindowDimensions();
  const [width, measure] = useState(0);
  const stacked = width > 0 && width < 300 * fontScale;
  const today = data.days.at(-1);
  const seconds = today?.seconds ?? 0;
  const counts = [0, 1, 2].map((i) => sum(data.decks.map((d) => phaseCounts(d)[i])));
  const available = sum(counts);
  const metrics = [
    { title: "Available", icon: "square.stack.3d.up", tint: color.blue, value: available },
    {
      title: "Reviewed",
      icon: "checkmark.circle",
      tint: color.green,
      value: sum(today?.ratings ?? []),
    },
    {
      title: "Study time",
      icon: "clock",
      tint: color.violet,
      value: seconds > 0 && seconds < 60 ? seconds + " sec" : Math.round(seconds / 60) + " min",
    },
  ] as const;
  return (
    <View style={[s.panel, s.pad, { flexGrow: 1, justifyContent: "space-between" }]}>
      <CardHeader title={expanded ? "Study progress" : "Today"}>
        <Week days={data.days} />
      </CardHeader>
      <View
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        style={stacked ? { gap: 10 } : [s.row, { gap: 8, alignItems: "flex-start" }]}
      >
        {metrics.map((metric) => (
          <View key={metric.title} accessible style={stacked ? s.between : { flex: 1, gap: 5 }}>
            <View style={[s.row, { gap: 5 }]}>
              {(stacked || width >= 355 * fontScale) && (
                <Icon name={metric.icon} size={14} tint={metric.tint} />
              )}
              <Text style={[s.caption, { flexShrink: 1 }]}>{metric.title}</Text>
            </View>
            <Text style={[s.value, { fontSize: expanded ? 25 : 21 }]}>{metric.value}</Text>
          </View>
        ))}
      </View>
      {available > 0 && <PhaseBar counts={counts} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="View statistics"
        hitSlop={8}
        onPress={() => router.navigate("/statistics")}
        style={({ pressed }) => [s.between, { opacity: pressed ? 0.6 : 1 }]}
      >
        {available > 0 ? (
          <Legend counts={counts} hideEmpty />
        ) : (
          <Text style={s.sub}>No cards due</Text>
        )}
        <View style={[s.row, { gap: 2 }]}>
          <Text style={[s.caption, { color: color.blue }]}>Statistics</Text>
          <Icon name="chevron.right" size={11} />
        </View>
      </Pressable>
    </View>
  );
}
