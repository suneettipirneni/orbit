import { GlassView } from "expo-glass-effect";
import { useHeaderHeight } from "expo-router/react-navigation";
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { CatalogFeature, CatalogImage } from "./catalog-feature";
import { cards, due, type Deck } from "./collection";
import { DeckLink, study } from "./deck-link";
import { padContentWidth } from "./layout";
import { CardHeader, Icon, usePageEdges, color, glassAvailable, pageInset, s } from "./ui";

const filters = {
  "All decks": (_deck: Deck) => true,
  "New cards": (deck: Deck) => deck.newCount > 0,
  Review: (deck: Deck) => deck.reviewCount > 0,
  Learning: (deck: Deck) => deck.learnCount > 0,
  "Caught up": (deck: Deck) => due(deck) === 0 && deck.totalIncludingChildren > 0,
};
type Filter = keyof typeof filters;

interface ShelfProps {
  /** Heading shown to the user. */
  title: string;
  /** Decks included in this shelf. */
  decks: Deck[];
  /** Available width for laying out deck covers. */
  room: number;
}

export function Shelf({ title, decks, room }: ShelfProps) {
  const { edge, padding } = usePageEdges();
  const width =
    room >= 600
      ? (room + 12) / Math.floor((room + 12) / 200) - 12
      : Math.min(218, Math.max(150, room * 0.46));
  if (!decks.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <CardHeader title={title}>
        <Text style={s.sub}>{decks.length}</Text>
      </CardHeader>
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        style={edge}
        data={decks}
        removeClippedSubviews
        windowSize={3}
        initialNumToRender={4}
        decelerationRate="fast"
        snapToInterval={width + 12}
        contentContainerStyle={{ ...padding, gap: 12 }}
        keyExtractor={(deck) => deck.deckId}
        renderItem={({ item: deck }) => (
          <View style={{ width }}>
            <DeckLink deck={deck} path={deck.name}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"Open " + deck.name + ", " + cards(deck.totalIncludingChildren)}
                style={{ gap: 7 }}
              >
                <View style={{ borderRadius: 16, borderCurve: "continuous", overflow: "hidden" }}>
                  <CatalogImage deck={deck} width={width} />
                </View>
                <Text style={[s.label, { fontWeight: "500" }]} numberOfLines={2}>
                  {deck.name}
                </Text>
                <Text style={[s.sub, { marginTop: -4 }]}>
                  {due(deck) ? due(deck) + " ready · " : ""}
                  {cards(deck.totalIncludingChildren)}
                </Text>
              </Pressable>
            </DeckLink>
            {due(deck) > 0 ? (
              <Pressable
                style={styles.play}
                accessibilityRole="button"
                accessibilityLabel={"Study " + deck.name}
                onPress={() => study(deck)}
              >
                <View style={styles.badge}>
                  <Icon name="play.fill" size={12} tint="#10131b" />
                </View>
              </Pressable>
            ) : (
              deck.totalIncludingChildren > 0 && (
                <View style={styles.play} pointerEvents="none">
                  <View style={styles.badge}>
                    <Icon name="checkmark" size={13} tint="#10131b" />
                  </View>
                </View>
              )
            )}
          </View>
        )}
      />
    </View>
  );
}

interface DeckGalleryProps {
  /** Decks included in this deck gallery. */
  decks: Deck[];
  /** Messages waiting to be displayed. */
  notices: ReactNode;
}

export function DeckGallery({ decks, notices }: DeckGalleryProps) {
  const { width } = useWindowDimensions();
  const [pane, measure] = useState(width);
  const { padding, page } = usePageEdges(padContentWidth);
  const room = Math.min(pane, page.maxWidth) - padding.paddingLeft - padding.paddingRight;
  // Native sticky headers dock at the very top of the screen, underneath
  // the transparent navigation bar. Follow its collapsing lower edge.
  const header = useHeaderHeight();
  const offset = useSharedValue(-1000);
  const onScroll = useAnimatedScrollHandler((event) => {
    offset.set(event.contentOffset.y);
  });
  const pinned = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(0, offset.get() + header) }],
  }));
  const [choice, choose] = useState<Filter>("All decks");
  const options = (Object.keys(filters) as Filter[]).filter((name) => decks.some(filters[name]));
  const selected = options.includes(choice) ? choice : "All decks";
  const filtered = decks.filter(filters[selected]);
  const ready = filtered.filter((deck) => due(deck) > 0);
  const featured = (ready.length ? ready : filtered).slice(0, 5);
  return (
    <Animated.ScrollView
      style={s.screen}
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={[s.page, page, { paddingTop: 0, gap: 0 }]}
    >
      {/* Keep pinned controls clear of the side clock even while artwork scrolls beneath the tabs. */}
      <Animated.View
        style={[{ marginHorizontal: -pageInset, paddingVertical: 10, zIndex: 1 }, pinned]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: pageInset, gap: 10 }}
        >
          {options.map((name) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityState={{ selected: name === selected }}
              onPress={() => choose(name)}
              style={({ pressed }) => [
                styles.filter,
                {
                  opacity: pressed ? 0.65 : 1,
                  backgroundColor:
                    name === selected ? color.text : glassAvailable ? "transparent" : color.surface,
                },
              ]}
            >
              {glassAvailable && name !== selected && (
                <GlassView
                  pointerEvents="none"
                  style={[StyleSheet.absoluteFill, { borderRadius: 30 }]}
                  glassEffectStyle="regular"
                />
              )}
              <Text
                maxFontSizeMultiplier={1.6}
                style={[
                  s.label,
                  { fontSize: 16, color: name === selected ? color.bg : color.text },
                ]}
              >
                {name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </Animated.View>
      {notices}
      <View key={selected} style={{ gap: 22, paddingTop: 14 }}>
        {room > 60 && <CatalogFeature key={room} decks={featured} room={room} />}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/deck-name")}
          style={({ pressed }) => [
            s.row,
            s.panel,
            { padding: 10, paddingRight: 16, borderRadius: 32, opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <View style={styles.add}>
            <Icon name="rectangle.stack.badge.plus" size={19} />
          </View>
          <Text style={[s.label, { flex: 1 }]}>Create a deck</Text>
          <Icon name="chevron.right" size={14} />
        </Pressable>
        <Shelf title="Ready to study" decks={ready} room={room} />
        <Shelf title="Caught up" decks={filtered.filter(filters["Caught up"])} room={room} />
        <Shelf
          title="Empty decks"
          decks={filtered.filter((d) => !d.totalIncludingChildren)}
          room={room}
        />
      </View>
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  filter: { minHeight: 44, paddingHorizontal: 18, justifyContent: "center", borderRadius: 30 },
  play: {
    position: "absolute",
    right: 0,
    top: 0,
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    backgroundColor: "#ffffffee",
    height: 23,
    width: 30,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  add: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: color.selected,
  },
});
