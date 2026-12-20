import { router } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Defs, LinearGradient, Rect, Stop, Svg } from "react-native-svg";
import { artFor, palette, scenes } from "./cover-art";
import { cards, due, type Deck } from "./collection";
import { CoverBackground } from "./cover-background";
import { CoverIcon } from "./custom-cover";
import { EditCoverButton, study } from "./deck-link";
import { color, Icon, usePageEdges, s } from "./ui";

interface SessionPosterProps {
  /** Deck in scope for this operation. */
  deck: Deck;
  /** Horizontal extent available for layout. */
  width: number;
}

export function SessionPoster({ deck, width }: SessionPosterProps) {
  const art = artFor(deck);
  const { deep } = palette[art.tone];
  const { fontScale } = useWindowDimensions();
  return (
    <View
      style={[
        s.panel,
        { width, padding: 20, gap: 20, justifyContent: "space-between", backgroundColor: deep },
      ]}
    >
      {/* Keep the illustration and its fade in the same unpadded coordinate space. */}
      <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
        <View style={[StyleSheet.absoluteFill, { left: "48%" }]}>
          <CoverBackground
            width={width * 0.52}
            large
            printed={false}
            paper={scenes[art.scene].paper}
            art={art}
          />
        </View>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="shade" x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset={0.48} stopColor={deep} />
              <Stop offset={0.61} stopColor={deep} stopOpacity={0.42} />
              <Stop offset={0.76} stopColor={deep} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#shade)" />
        </Svg>
      </View>
      <View style={[s.row, { alignItems: "flex-start", justifyContent: "space-between" }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"Open " + deck.name}
          onPress={() => router.push({ pathname: "/deck", params: { id: deck.deckId } })}
          style={{ flex: 1, gap: 3, maxWidth: "65%" }}
        >
          <Text
            style={[s.sub, { fontWeight: "600", color: "#ffffffed" }]}
            maxFontSizeMultiplier={1.6}
          >
            {cards(due(deck))} ready
          </Text>
          <Text
            style={[
              s.title,
              {
                fontSize: 28,
                color: "#fff",
                textShadowColor: "#0006",
                textShadowRadius: 5,
                textShadowOffset: { width: 0, height: 1 },
              },
            ]}
            numberOfLines={2}
            maxFontSizeMultiplier={1.8}
          >
            {deck.name}
          </Text>
        </Pressable>
        {art.symbol !== "none" && fontScale <= 1.1 && (
          <CoverIcon name={art.symbol} tint="#ffffff" size={34} />
        )}
      </View>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"Start studying " + deck.name}
          onPress={() => study(deck)}
          style={({ pressed }) => [s.row, styles.start, { opacity: pressed ? 0.75 : 1 }]}
        >
          <Icon name="play.fill" size={14} tint={deep} />
          <Text
            maxFontSizeMultiplier={1.5}
            style={[s.label, { color: deep, fontSize: 16, flexShrink: 1 }]}
          >
            Start studying
          </Text>
        </Pressable>
        <EditCoverButton deck={deck} />
      </View>
    </View>
  );
}

interface NextSessionsProps {
  /** Decks included in this next sessions. */
  decks: Deck[];
}

export function NextSessions({ decks }: NextSessionsProps) {
  const { edge, padding } = usePageEdges();
  const [width, measure] = useState(0);
  const ready = decks.filter((deck) => due(deck) > 0);
  const itemWidth = ready.length > 1 ? width - 20 : width;
  const total = ready.reduce((n, deck) => n + due(deck), 0);
  return (
    <View style={{ gap: 10 }} onLayout={(e) => measure(e.nativeEvent.layout.width)}>
      <View style={s.between}>
        <Text accessibilityRole="header" style={[s.heading, { fontSize: 22 }]}>
          Up next
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={total + " available, open Decks"}
          hitSlop={12}
          onPress={() => router.navigate("/library")}
          style={[s.row, { gap: 4 }]}
        >
          <Text style={[s.sub, { color: color.blue }]}>{total} available</Text>
          <Icon name="chevron.right" size={12} />
        </Pressable>
      </View>
      {itemWidth > 0 && (
        <FlatList
          horizontal
          data={ready}
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={itemWidth + 12}
          contentContainerStyle={{ gap: 12, ...padding }}
          style={edge}
          initialNumToRender={2}
          windowSize={3}
          keyExtractor={(deck) => deck.deckId}
          renderItem={({ item }) => <SessionPoster deck={item} width={itemWidth} />}
        />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  start: {
    minHeight: 44,
    backgroundColor: "white",
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 7,
    borderRadius: 40,
    flexShrink: 1,
  },
});
