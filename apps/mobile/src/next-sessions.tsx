import { router } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { cards, due, type Deck } from "./collection";
import { Cover } from "./artwork";
import { Glow } from "./decks";
import { EditCoverButton, study } from "./deck-link";
import { color, Icon, usePageEdges, s } from "./ui";

interface SessionPosterProps {
  /** Deck in scope for this operation. */
  deck: Deck;
  /** Horizontal extent available for layout. */
  width: number;
}

export function SessionPoster({ deck, width }: SessionPosterProps) {
  const { fontScale } = useWindowDimensions();
  const compact = width < 330 || fontScale > 1.25;
  const art = deck.art ?? deck.inheritedArt;
  const start = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"Start studying " + deck.name}
      onPress={() => study(deck)}
      style={({ pressed }) => [s.row, styles.start, { opacity: pressed ? 0.75 : 1 }]}
    >
      <Icon name="play.fill" size={13} tint={color.actionInk} />
      <Text maxFontSizeMultiplier={1.5} style={[s.label, styles.startLabel]}>
        Start studying
      </Text>
    </Pressable>
  );
  return (
    <View style={[s.panel, s.pad, { width, justifyContent: "center" }]}>
      <Glow name={deck.name} art={art} left={false} />
      <View style={s.row}>
        <View style={{ flex: 1, gap: 14 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Open " + deck.name}
            onPress={() => router.push({ pathname: "/deck", params: { id: deck.deckId } })}
            style={{ gap: 3, minHeight: 44 }}
          >
            <Text style={[s.caption, { color: color.accent }]}>{cards(due(deck))} ready</Text>
            <Text style={s.title} numberOfLines={2} maxFontSizeMultiplier={1.8}>
              {deck.name}
            </Text>
          </Pressable>
          {!compact && start}
        </View>
        <EditCoverButton deck={deck}>
          <Cover name={deck.name} art={art} width={compact ? 60 : 84} />
        </EditCoverButton>
      </View>
      {compact && start}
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
          <Text style={[s.sub, { color: color.accent }]}>{total} available</Text>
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
          contentContainerStyle={{ gap: 12, ...padding, paddingVertical: 12 }}
          style={[edge, { marginVertical: -12 }]}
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
  startLabel: { color: color.actionInk, fontSize: 16, flexShrink: 1 },
  start: {
    minHeight: 44,
    backgroundColor: color.action,
    alignSelf: "flex-start",
    boxShadow: "0 4px 10px -3px #264ad831",
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 7,
    borderRadius: 13,
    flexShrink: 1,
  },
});
