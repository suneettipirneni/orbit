import { useCardRevision } from "./card-revision";
import { DeckMark } from "./deck-mark";
import { useAsyncRead, type ReadResult } from "@orbit/react-hooks";
import { router, useIsFocused } from "expo-router";
import { Suspense, use, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Cover } from "./artwork";
import { cards, cardBrowser, due, sum, type CardRow, type Deck } from "./collection";
import { study } from "./decks";
import { useDeckRoutes, useStudyLayout } from "./layout";
import {
  cardInset,
  CardHeader,
  color,
  Icon,
  names,
  phaseCounts,
  phases,
  s,
  Skeleton,
  State,
} from "./ui";

const playWidth = 32 + 2 * cardInset;
const coverWidth = 40;
const rowGap = 10;

interface StudyQueueProps {
  /** Decks included in this study queue. */
  decks: Deck[];
  /** Opens the requested item. */
  open: (id: string) => void;
}

export function StudyQueue({ decks, open }: StudyQueueProps) {
  const [all, showAll] = useState(false);
  const [width, measure] = useState(0);
  const { fontScale } = useWindowDimensions();
  const columns = width >= 420 * Math.max(1, fontScale);
  const phaseWidth = Math.max(58, Math.min(132, Math.floor(width * 0.14)));
  const available = decks.filter((d) => due(d)).sort((a, b) => due(b) - due(a));
  const visible = all ? available : available.slice(0, 4);
  if (!available.length) return null;
  return (
    <View
      style={[s.panel, { width: "100%" }]}
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
    >
      <CardHeader inset title="Study queue">
        <Text style={s.sub}>{cards(sum(available.map(due)))} available</Text>
      </CardHeader>
      {columns && (
        <View
          style={[
            s.row,
            { paddingLeft: cardInset, paddingRight: playWidth, paddingTop: 12, gap: rowGap },
          ]}
        >
          <Text style={[s.caption, { flex: 1 }]}>Deck</Text>
          {names.map((label, i) => (
            <View
              key={label}
              style={[s.row, { width: phaseWidth, gap: 5, justifyContent: "center" }]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[s.caption, { color: phases[i] }]}
              >
                {label}
              </Text>
            </View>
          ))}
        </View>
      )}
      {visible.map((deck, index) => (
        <View key={deck.deckId}>
          {index > 0 && <View style={[s.line, { marginLeft: cardInset + coverWidth + rowGap }]} />}
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                deck.name +
                ", " +
                phaseCounts(deck)
                  .map((n, i) => n + " " + names[i])
                  .join(", ")
              }
              onPress={() => open(deck.deckId)}
              style={({ pressed }) => [
                s.row,
                {
                  flex: 1,
                  paddingLeft: cardInset,
                  gap: rowGap,
                  paddingVertical: 12,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <View style={{ width: coverWidth, alignItems: "center" }}>
                <Cover name={deck.name} art={deck.art ?? deck.inheritedArt} width={30} />
              </View>
              <View style={{ gap: 4, flex: 1 }}>
                <Text style={s.label} numberOfLines={1}>
                  {deck.name}
                </Text>
                {columns ? (
                  <Text style={s.caption}>{cards(deck.totalIncludingChildren)} total</Text>
                ) : (
                  <View style={[s.row, { flexWrap: "wrap", gap: 8 }]}>
                    {phaseCounts(deck).map(
                      (n, i) =>
                        n > 0 && (
                          <Text key={names[i]} style={[s.caption, { color: phases[i] }]}>
                            {n} {names[i].toLowerCase()}
                          </Text>
                        ),
                    )}
                  </View>
                )}
              </View>
              {columns &&
                phaseCounts(deck).map((n, i) => (
                  <Text
                    key={names[i]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      s.label,
                      {
                        width: phaseWidth,
                        textAlign: "center",
                        fontVariant: ["tabular-nums"],
                        color: n ? phases[i] : color.muted,
                      },
                    ]}
                  >
                    {n}
                  </Text>
                ))}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Study " + deck.name}
              onPress={() => study(deck)}
              style={({ pressed }) => ({
                width: playWidth,
                minHeight: 52,
                justifyContent: "center",
                alignItems: "center",
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Icon name="play.circle.fill" size={32} />
            </Pressable>
          </View>
        </View>
      ))}
      {available.length > 4 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: all }}
          onPress={() => showAll(!all)}
          style={s.item}
        >
          <Text style={s.link}>
            {all ? "Show fewer" : "Show all " + available.length + " decks"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// The preview consumes just the first page. Never leave a search cursor open
// while a user is studying, or when they switch decks mid-request.
async function recent(deck: string | undefined) {
  const page = await cardBrowser.preview("", deck ?? null, deck ? 6 : 4);
  return page.rows;
}

interface RecentCardsProps {
  /** Deck in scope for this operation. */
  deck?: Deck;
}

export function RecentCards({ deck }: RecentCardsProps) {
  const focused = useIsFocused();
  const revision = useCardRevision();
  const { source } = useAsyncRead(recent, deck?.deckId, revision, {
    enabled: focused,
    reuseOnResume: true,
  });
  return (
    <View style={[s.panel, { flexGrow: 1 }]}>
      <CardHeader inset title="Recently added">
        {!deck && (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push("/cards")}>
            <Text style={s.link}>Browse all</Text>
          </Pressable>
        )}
      </CardHeader>
      <Suspense
        fallback={
          <View style={{ padding: 18 }}>
            <Skeleton width="100%" height={150} />
          </View>
        }
      >
        <Preview source={source} deck={deck} />
      </Suspense>
    </View>
  );
}

interface PreviewProps {
  /** Read started by the owner for this view. */
  source: Promise<ReadResult<CardRow[]>>;
  /** Deck in scope for this operation. */
  deck?: Deck;
}

export function Preview({ source, deck }: PreviewProps) {
  const { wide } = useStudyLayout();
  const routes = useDeckRoutes();
  const result = use(source);
  if (result.error !== undefined || !result.data.length)
    return <Text style={[s.sub, { padding: 18 }]}>{result.error ?? "No cards yet"}</Text>;
  return (
    <>
      {result.data.map((card, i) => (
        <View key={card.id} style={{ flexGrow: 1 }}>
          {i > 0 && <View style={[s.line, { marginLeft: cardInset + (deck ? 0 : 32 + rowGap) }]} />}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push(
                wide
                  ? {
                      pathname: routes.cards,
                      params: { card: card.id, deck: deck?.deckId, name: deck?.name },
                    }
                  : { pathname: routes.card, params: { id: card.id } },
              )
            }
            style={({ pressed }) => [
              s.item,
              {
                paddingVertical: deck ? 13 : 9,
                gap: rowGap,
                flexGrow: 1,
                backgroundColor: pressed ? color.raised : "transparent",
              },
            ]}
          >
            {!deck && (
              <View style={{ width: 32, alignItems: "center" }}>
                <DeckMark name={card.deck} width={23} />
              </View>
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <Text numberOfLines={2} style={[s.body, { fontSize: 16 }]}>
                {card.title}
              </Text>
              {!deck && (
                <Text numberOfLines={1} ellipsizeMode="head" style={s.caption}>
                  {card.deck}
                </Text>
              )}
            </View>
            {card.marked && <Icon name="star.fill" tint={color.orange} size={14} />}
            <State queue={card.queue} />
            <Icon name="chevron.right" tint={color.muted} size={13} />
          </Pressable>
        </View>
      ))}
    </>
  );
}
