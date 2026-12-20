import { padContentWidth, useStudyLayout } from "./layout";
import { DeckLink, study } from "./deck-link";
import { memo, useCallback, useState, type ReactNode } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { Cover } from "./artwork";

import { cards, due, type Deck } from "./collection";
import {
  ScreenFrame,
  CardHeader,
  cardInset,
  groupRow,
  Dot,
  Icon,
  color,
  phases,
  phaseCounts,
  s,
} from "./ui";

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
          <DeckLink deck={deck} path={path}>
            <Pressable
              accessibilityLabel={
                deck.name + ", " + cards(deck.totalIncludingChildren) + ", " + count + " available"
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
              <View style={{ width: 46, alignItems: "center" }}>
                <Cover name={path} art={deck.art ?? deck.inheritedArt} width={36} />
              </View>
              <View style={{ flex: 1, gap: 5 }}>
                <Text maxFontSizeMultiplier={2} style={s.label}>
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
          </DeckLink>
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
                width: 38,
                height: 38,
                borderRadius: 19,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: color.selected,
                paddingLeft: 2,
              }}
            >
              <Icon name="play.fill" size={15} />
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
        removeClippedSubviews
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
          <View style={groupRow(index, rows.length)}>
            {index === 0 ? (
              listHeader
            ) : (
              <View
                style={[
                  s.line,
                  { marginLeft: item.parent === parent ? cardInset + 56 : cardInset },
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
        <CardHeader inset title={needle ? "Results" : available ? "Available today" : "All decks"}>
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
