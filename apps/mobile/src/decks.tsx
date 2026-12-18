import { padContentWidth, useDeckRoutes, useStudyLayout } from "./layout";
import { Week } from "./ui";
import { Link, router } from "expo-router";
import { memo, useCallback, useState, type ReactNode } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Svg, Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { Cover, OrbitPlanet } from "./artwork";
import { coverColors } from "./cover-art";
import { beginStudy, cards, due, sum, type Deck, type Library } from "./collection";
import {
  ScreenFrame,
  CardHeader,
  cardInset,
  pageInset,
  Counts,
  Button,
  Dot,
  Icon,
  Legend,
  PhaseBar,
  color,
  phases,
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
  path = deck.name,
  detail = false,
}: {
  deck: Deck;
  path?: string;
  detail?: boolean;
}) {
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
  const metrics = [
    { title: "Available", icon: "square.stack.3d.up", tint: color.blue, value: sum(counts) },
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
      {sum(counts) > 0 && <PhaseBar counts={counts} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="View statistics"
        hitSlop={8}
        onPress={() => router.navigate("/statistics")}
        style={({ pressed }) => [s.between, { opacity: pressed ? 0.6 : 1 }]}
      >
        {sum(counts) > 0 ? (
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

const QueueRow = memo(function QueueRow({
  deck,
  parent,
  open,
  toggle,
}: {
  deck: Deck;
  parent: string;
  open: boolean;
  toggle: (id: string) => void;
}) {
  const routes = useDeckRoutes();
  const count = due(deck);
  const path = parent + deck.name;
  const nested = deck.children.length > 0;
  return (
    <View>
      <View style={[s.row, { gap: 0, paddingRight: cardInset - 6, minHeight: 68 }]}>
        {nested && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={deck.name + " subdecks"}
            onPress={() => toggle(deck.deckId)}
            style={{ width: 44, minHeight: 56, justifyContent: "center", alignItems: "center" }}
          >
            <Icon name={open ? "chevron.down" : "chevron.right"} tint={color.muted} size={12} />
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Link
            href={{ pathname: routes.deck, params: { id: deck.deckId } }}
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
                  borderRadius: s.panel.borderRadius,
                  gap: 10,
                  paddingVertical: 13,
                  paddingLeft: nested ? 0 : parent ? 32 : cardInset,
                  paddingRight: 6,
                }}
              >
                <View style={{ width: 40, alignItems: "center" }}>
                  <Cover name={path} art={deck.art ?? deck.inheritedArt} width={30} />
                </View>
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
                title="Edit deck"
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
    </View>
  );
});

type Entry = { deck: Deck; parent: string; open: boolean };
const deckKey = (item: Entry) => item.deck.deckId;

// A single scroll owner keeps both top-level and expanded subdecks virtualized.
// Disclosure state lives above the rows so recycling never closes a branch.
export function DeckList({
  decks,
  parent = "",
  search = "",
  listHeader,
  header,
  footer,
  empty,
  compact = false,
}: {
  decks: Deck[];
  parent?: string;
  search?: string;
  listHeader: ReactNode;
  header: ReactNode;
  footer?: ReactNode;
  empty?: ReactNode;
  compact?: boolean;
}) {
  const { pad } = useStudyLayout();
  const [state, setState] = useState({ search, toggled: new Set<string>() });
  const toggle = useCallback(
    (id: string) => {
      setState((previous) => {
        const toggled = new Set(previous.search === search ? previous.toggled : []);
        if (toggled.has(id)) toggled.delete(id);
        else toggled.add(id);
        return { search, toggled };
      });
    },
    [search],
  );
  const rows: Entry[] = [];
  function visit(branch: Deck[], path: string) {
    for (const deck of branch) {
      const open = !!search !== (state.search === search && state.toggled.has(deck.deckId));
      rows.push({ deck, parent: path, open });
      if (open && deck.children.length) visit(deck.children, path + deck.name + "::");
    }
  }
  visit(decks, parent);
  return (
    <ScreenFrame>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        style={s.screen}
        contentContainerStyle={[
          s.page,
          { gap: 0 },
          pad && { maxWidth: padContentWidth },
          compact && { paddingTop: 8 },
        ]}
        data={rows}
        keyExtractor={deckKey}
        windowSize={7}
        initialNumToRender={10}
        ListHeaderComponent={
          header ? (
            <View
              style={{
                gap: compact ? 18 : 24,
                paddingBottom: rows.length || empty ? (compact ? 18 : 24) : 0,
              }}
            >
              {header}
            </View>
          ) : undefined
        }
        ListFooterComponent={footer ? <View style={{ paddingTop: 18 }}>{footer}</View> : undefined}
        ListEmptyComponent={
          empty ? (
            <View style={s.panel}>
              {listHeader}
              {empty}
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <View
            style={[
              s.panel,
              index > 0 && { borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
              index < rows.length - 1 && {
                borderBottomWidth: 0,
                borderBottomLeftRadius: 0,
                borderBottomRightRadius: 0,
              },
            ]}
          >
            {index === 0 ? (
              listHeader
            ) : (
              <View
                style={[
                  s.line,
                  { marginLeft: item.parent === parent ? cardInset + 50 : cardInset },
                ]}
              />
            )}
            <QueueRow {...item} toggle={toggle} />
          </View>
        )}
      />
    </ScreenFrame>
  );
}
export function Queue({
  decks,
  query,
  available,
  resetFilter,
  header,
  footer,
}: {
  header: ReactNode;
  footer: ReactNode;
  decks: Deck[];
  query: string;
  available: boolean;
  resetFilter: () => void;
}) {
  const { pad } = useStudyLayout();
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
    <DeckList
      decks={visible}
      compact
      search={needle}
      footer={footer}
      header={header}
      listHeader={
        <CardHeader
          inset
          title={
            needle ? "Results" : available ? "Available today" : pad ? "All decks" : "Study queue"
          }
        >
          {available ? (
            <Pressable accessibilityRole="button" hitSlop={10} onPress={resetFilter}>
              <Text style={s.link}>Show all</Text>
            </Pressable>
          ) : (
            <Text maxFontSizeMultiplier={2} style={s.sub}>
              {visible.length} {visible.length === 1 ? "deck" : "decks"}
            </Text>
          )}
        </CardHeader>
      }
      empty={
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
      }
    />
  );
}
