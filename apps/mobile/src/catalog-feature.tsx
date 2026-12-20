import { GlassView } from "expo-glass-effect";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Defs, LinearGradient, Rect, Stop, Svg } from "react-native-svg";
import { artFor, palette, scenes } from "./cover-art";
import { cards, due, type Deck } from "./collection";
import { CoverBackground } from "./cover-background";
import { CoverIcon } from "./custom-cover";
import { study } from "./deck-link";
import { useDeckRoutes } from "./layout";
import { color, glassAvailable, usePageEdges, s } from "./ui";

interface CatalogImageProps {
  /** Deck in scope for this operation. */
  deck: Deck;
  /** Horizontal extent available for layout. */
  width: number;
}

export function CatalogImage({ deck, width }: CatalogImageProps) {
  const art = artFor(deck);
  return (
    <View
      pointerEvents="none"
      aria-hidden
      style={{ width, height: Math.round(width * 0.68), overflow: "hidden" }}
    >
      <CoverBackground
        key={width}
        width={width}
        large
        landscape
        art={art}
        paper={scenes[art.scene].paper}
        printed={false}
      />
      {art.symbol !== "none" && (
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          <View
            style={{
              padding: 12,
              borderRadius: 44,
              backgroundColor: glassAvailable ? "transparent" : "#08173599",
            }}
          >
            {glassAvailable && (
              <GlassView
                glassEffectStyle="regular"
                colorScheme="dark"
                style={[StyleSheet.absoluteFill, { borderRadius: 44 }]}
              />
            )}
            <CoverIcon name={art.symbol} tint="#fff" size={width > 240 ? 46 : 28} />
          </View>
        </View>
      )}
    </View>
  );
}

export function Feature({ deck, width }: CatalogImageProps) {
  const { deep, ridge, horizon } = palette[artFor(deck).tone];
  const routes = useDeckRoutes();
  const count = due(deck);
  const label = !count
    ? deck.totalIncludingChildren
      ? "Caught up"
      : "Empty deck"
    : deck.reviewCount
      ? "Ready for review"
      : deck.learnCount
        ? "Keep learning"
        : "New cards";
  return (
    <View style={[s.panel, { width, backgroundColor: deep }]}>
      <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="tint" x1="0%" y1="50%" x2="88%" y2="100%">
              <Stop offset={0} stopColor={ridge} />
              <Stop offset={1} stopColor={deep} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#tint)" />
        </Svg>
      </View>
      <Pressable
        onPress={() => router.push({ pathname: routes.deck, params: { id: deck.deckId } })}
        accessibilityRole="button"
        accessibilityLabel={"Open " + deck.name + ", " + cards(deck.totalIncludingChildren)}
        style={{ flexGrow: 1 }}
      >
        <CatalogImage deck={deck} width={width} />
        <View style={{ alignItems: "center", paddingHorizontal: 16, paddingTop: 16, gap: 4 }}>
          <Text
            maxFontSizeMultiplier={1.5}
            style={[
              s.caption,
              {
                letterSpacing: 0.8,
                color: horizon,
                fontWeight: "700",
                textTransform: "uppercase",
              },
            ]}
          >
            {label}
          </Text>
          <Text
            maxFontSizeMultiplier={1.6}
            numberOfLines={2}
            style={[s.title, { fontSize: 23, color: "white", textAlign: "center" }]}
          >
            {deck.name}
          </Text>
          <Text
            maxFontSizeMultiplier={1.6}
            style={[s.sub, { color: "#ffffffcf", textAlign: "center" }]}
          >
            {count ? count + " available  ·  " : null}
            {cards(deck.totalIncludingChildren)}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={(count ? "Start studying " : "View deck ") + deck.name}
        onPress={() =>
          count ? study(deck) : router.push({ pathname: routes.deck, params: { id: deck.deckId } })
        }
        style={({ pressed }) => ({
          backgroundColor: horizon,
          opacity: pressed ? 0.7 : 1,
          alignItems: "center",
          justifyContent: "center",
          margin: 16,
          minHeight: 48,
          padding: 10,
          borderRadius: 32,
        })}
      >
        <Text maxFontSizeMultiplier={1.6} style={[s.label, { color: deep, textAlign: "center" }]}>
          {count ? "Start studying" : "View deck"}
        </Text>
      </Pressable>
    </View>
  );
}

interface CatalogFeatureProps {
  /** Decks included in this catalog feature. */
  decks: Deck[];
  /** Available width for laying out deck covers. */
  room: number;
}

export function CatalogFeature({ decks, room }: CatalogFeatureProps) {
  const { edge, padding } = usePageEdges();
  const [page, select] = useState(0);
  // Keep a peek on phones. On wider windows, snap by one full tile
  // and stop once the last group fills the available width.
  const columns = Math.max(1, Math.min(decks.length, Math.floor((room + 14) / 310)));
  const width =
    columns > 1 ? (room + 14) / columns - 14 : Math.min(406, room - (decks.length > 1 ? 34 : 0));
  const positions = decks.length - columns + 1;
  const extra = columns > 1 ? 0 : room - width;
  const center = decks.length === 1 ? extra / 2 : 0;
  const stride = width + 14;
  return (
    <View style={{ gap: 10 }}>
      <FlatList
        horizontal
        data={decks}
        key={width}
        keyExtractor={(d) => d.deckId}
        style={edge}
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={stride}
        disableIntervalMomentum
        contentContainerStyle={{
          gap: 14,
          paddingLeft: padding.paddingLeft + center,
          paddingRight: padding.paddingRight + extra - center,
        }}
        onMomentumScrollEnd={(e) => select(Math.round(e.nativeEvent.contentOffset.x / stride))}
        initialNumToRender={2}
        removeClippedSubviews
        windowSize={3}
        renderItem={({ item }) => <Feature deck={item} width={width} />}
      />
      {positions > 1 && (
        <View style={[s.row, { justifyContent: "center", gap: 8 }]} aria-hidden>
          {decks.slice(0, positions).map((d, i) => (
            <View
              key={d.deckId}
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: color.text,
                opacity: i === Math.min(page, positions - 1) ? 1 : 0.21,
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}
