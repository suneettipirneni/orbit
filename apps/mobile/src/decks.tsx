import { Link, router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Svg, Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { Cover, OrbitPlanet, colors, toneFor } from "./artwork";
import { cards, due, sum, type Deck, type Library } from "./collection";
import {
  Counts,
  Button,
  Dot,
  Icon,
  Legend,
  PhaseBar,
  Week,
  color,
  phases,
  phaseCounts,
  s,
} from "./ui";

export function study(deck: Deck) {
  router.push({ pathname: "/review", params: { deck: deck.deckId, name: deck.name } });
}
function Glow({ name }: { name: string }) {
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", width: 370, height: 310, top: -95, left: -130 }}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="halo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={colors[toneFor(name)][0]} stopOpacity={0.35} />
            <Stop offset="1" stopColor={colors[toneFor(name)][0]} stopOpacity={0} />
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
  path = deck.name,
  detail = false,
}: {
  deck: Deck;
  path?: string;
  detail?: boolean;
}) {
  const ready = due(deck);
  const { fontScale, width } = useWindowDimensions();
  const stack = fontScale > 1.4 || width < 350;
  return (
    <View style={{ gap: 16 }}>
      <View
        style={[
          s.row,
          { gap: 22, paddingVertical: 6, paddingLeft: 4 },
          stack && { flexDirection: "column", alignItems: "flex-start" },
        ]}
      >
        <Glow name={path} />
        <Cover name={path} width={84} />
        <View style={{ flexShrink: 1, maxWidth: "100%", gap: 4, alignItems: "flex-start" }}>
          <Text maxFontSizeMultiplier={2} style={s.sub}>
            {detail ? cards(deck.totalIncludingChildren) + " total" : "Up next  ·  " + cards(ready)}
          </Text>
          <Text maxFontSizeMultiplier={2} style={s.title}>
            {deck.name}
          </Text>
          {ready > 0 ? (
            <View style={{ marginTop: 8, maxWidth: "100%" }}>
              <Button inline icon="play.fill" label="Start studying" press={() => study(deck)} />
            </View>
          ) : (
            <Text maxFontSizeMultiplier={2} style={s.sub}>
              {deck.totalIncludingChildren ? "All caught up" : "No cards yet"}
            </Text>
          )}
        </View>
      </View>
      {detail && (
        <>
          <View style={s.between}>
            <Text style={s.label}>Available today</Text>
            <Text style={s.label}>{ready}</Text>
          </View>
          <PhaseBar counts={phaseCounts(deck)} total={deck.totalIncludingChildren} />
          <Counts deck={deck} />
        </>
      )}
    </View>
  );
}
export function Today({ data }: { data: Library }) {
  const stacked = useWindowDimensions().fontScale > 1.25;
  const today = data.days.at(-1);
  const seconds = today?.seconds ?? 0;
  const counts = [0, 1, 2].map((i) => sum(data.decks.map((d) => phaseCounts(d)[i])));
  return (
    <View style={{ gap: 13 }}>
      <View style={s.between}>
        <Text maxFontSizeMultiplier={2} accessibilityRole="header" style={s.heading}>
          Today
        </Text>
        <Week days={data.days} />
      </View>
      <View style={stacked ? { gap: 12 } : s.between}>
        {["Available", "Reviewed", "Study time"].map((label, i) => (
          <View key={label} accessible style={stacked ? s.between : { gap: 4 }}>
            <View style={[s.row, { gap: 5 }]}>
              <Icon
                size={14}
                tint={[color.blue, color.green, color.violet][i]}
                name={(["square.stack.3d.up", "checkmark.circle", "clock"] as const)[i]}
              />
              <Text maxFontSizeMultiplier={2} style={s.caption}>
                {label}
              </Text>
            </View>
            <Text maxFontSizeMultiplier={2} style={s.value}>
              {
                [
                  sum(counts),
                  sum(today?.ratings ?? []),
                  seconds > 0 && seconds < 60 ? seconds : Math.round(seconds / 60),
                ][i]
              }
              {i === 2 && (
                <Text maxFontSizeMultiplier={2} style={s.sub}>
                  {seconds > 0 && seconds < 60 ? " sec" : " min"}
                </Text>
              )}
            </Text>
          </View>
        ))}
      </View>
      <PhaseBar counts={counts} />
      <Legend counts={counts} />
    </View>
  );
}

function QueueRow({
  deck,
  parent,
  expanded = false,
}: {
  deck: Deck;
  parent: string;
  expanded?: boolean;
}) {
  const [open, expand] = useState(expanded);
  const count = due(deck);
  const path = parent + deck.name;
  const nested = deck.children.length > 0;
  return (
    <View>
      <View style={[s.row, { gap: 0, paddingRight: 8, minHeight: 68 }]}>
        {nested && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={deck.name + " subdecks"}
            onPress={() => expand(!open)}
            style={{ width: 44, minHeight: 56, justifyContent: "center", alignItems: "center" }}
          >
            <Icon name={open ? "chevron.down" : "chevron.right"} tint={color.muted} size={12} />
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Link
            href={{ pathname: "/deck", params: { id: deck.deckId } }}
            role="button"
            asChild
            push
          >
            <Link.Trigger>
              <Pressable
                accessibilityLabel={
                  deck.name +
                  ", " +
                  cards(deck.totalIncludingChildren) +
                  ", " +
                  count +
                  " available"
                }
                role="button"
                accessible
                accessibilityHint="Opens deck details"
                style={{
                  ...s.row,
                  backgroundColor: color.surface,
                  borderRadius: 16,
                  gap: 12,
                  paddingVertical: 13,
                  paddingLeft: nested ? 0 : parent ? 32 : 15,
                  paddingRight: 6,
                }}
              >
                <Cover name={path} width={30} />
                <View style={{ flex: 1, gap: 5 }}>
                  <Text maxFontSizeMultiplier={2} style={[s.label, { fontSize: 16 }]}>
                    {deck.name}
                  </Text>
                  <View style={[s.row, { gap: 10, flexWrap: "wrap" }]}>
                    {phaseCounts(deck).map((n, i) =>
                      n > 0 ? (
                        <View key={i} style={[s.row, { gap: 4 }]}>
                          <Dot tint={phases[i]} />
                          <Text maxFontSizeMultiplier={2} style={s.caption}>
                            {n} {["new", "learning", "review"][i]}
                          </Text>
                        </View>
                      ) : null,
                    )}
                    <Text maxFontSizeMultiplier={2} style={s.caption}>
                      {deck.totalIncludingChildren} total
                    </Text>
                  </View>
                </View>
              </Pressable>
            </Link.Trigger>
            <Link.Menu>
              {count > 0 && (
                <Link.MenuAction icon="play.fill" title="Study now" onPress={() => study(deck)} />
              )}
              {!deck.filtered && (
                <Link.MenuAction
                  icon="square.and.pencil"
                  title="Add note"
                  onPress={() =>
                    router.push({ pathname: "/editor", params: { deck: deck.deckId } })
                  }
                />
              )}
              <Link.MenuAction
                icon="pencil"
                title="Rename deck"
                onPress={() =>
                  router.push({ pathname: "/deck-name", params: { id: deck.deckId, path } })
                }
              />
              <Link.MenuAction
                icon="rectangle.stack.badge.plus"
                title="New subdeck"
                onPress={() =>
                  router.push({ pathname: "/deck-name", params: { path: path + "::" } })
                }
              />
            </Link.Menu>
          </Link>
        </View>
        {count > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"Study " + deck.name}
            onPress={() => study(deck)}
            style={({ pressed }) => ({
              width: 46,
              height: 48,
              justifyContent: "center",
              alignItems: "center",
              opacity: pressed ? 0.55 : 1,
            })}
          >
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: color.selected,
                paddingLeft: 2,
              }}
            >
              <Icon name="play.fill" size={13} />
            </View>
          </Pressable>
        ) : (
          <View style={{ width: 46, alignItems: "center" }}>
            <Icon
              name={deck.totalIncludingChildren ? "checkmark.circle" : "minus"}
              tint={color.muted}
              size={18}
            />
          </View>
        )}
      </View>
      {open &&
        deck.children.map((child) => (
          <View key={child.deckId}>
            <View style={s.line} />
            <QueueRow deck={child} expanded={expanded} parent={path + "::"} />
          </View>
        ))}
    </View>
  );
}
export function DeckList({
  decks,
  parent = "",
  expanded = false,
}: {
  decks: Deck[];
  parent?: string;
  expanded?: boolean;
}) {
  return (
    <View style={s.panel}>
      {decks.map((deck, i) => (
        <View key={deck.deckId}>
          {i > 0 && <View style={[s.line, { marginLeft: 62 }]} />}
          <QueueRow deck={deck} expanded={expanded} parent={parent} />
        </View>
      ))}
    </View>
  );
}
export function Queue({
  decks,
  query,
  available,
  resetFilter,
}: {
  decks: Deck[];
  query: string;
  available: boolean;
  resetFilter: () => void;
}) {
  const needle = query.trim().toLowerCase();
  function matching(branch: Deck[], path = ""): Deck[] {
    return branch.flatMap((deck) => {
      const name = path + deck.name;
      const children = matching(deck.children, name + "::");
      if (!children.length && (!name.toLowerCase().includes(needle) || (available && !due(deck))))
        return [];
      return [{ ...deck, children }];
    });
  }
  const visible = needle || available ? matching(decks) : decks;
  return (
    <View style={{ gap: 12 }}>
      <View style={s.between}>
        <Text maxFontSizeMultiplier={2} accessibilityRole="header" style={s.heading}>
          {needle ? "Results" : available ? "Available today" : "Study queue"}
        </Text>
        {available ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={resetFilter}>
            <Text style={s.link}>Show all</Text>
          </Pressable>
        ) : (
          <Text maxFontSizeMultiplier={2} style={s.sub}>
            {visible.length} {visible.length === 1 ? "deck" : "decks"}
          </Text>
        )}
      </View>
      {visible.length ? (
        <DeckList key={needle} decks={visible} expanded={!!needle} />
      ) : (
        <View style={s.center}>
          <Icon
            name={needle ? "magnifyingglass" : "checkmark.circle"}
            tint={color.muted}
            size={36}
          />
          <Text style={s.heading}>{needle ? "No matching decks" : "All caught up"}</Text>
          <Text maxFontSizeMultiplier={2} style={s.sub}>
            {needle ? "Try a different deck name." : "No cards are available to study."}
          </Text>
        </View>
      )}
    </View>
  );
}
