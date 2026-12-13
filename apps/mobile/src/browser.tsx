import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { pendingRead } from "@orbit/react-hooks";
import { Suspense, use, startTransition, useCallback, useRef, useState, memo } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { cards, db, message, type CardRow } from "./collection";
import { Cover } from "./artwork";
import { Icon, LoadError, Skeleton, State, color, s } from "./ui";

const labels = ["All cards", "Due", "New", "Marked"];
const scopes = ["", "is:due", "is:new", "tag:marked"];
type CardPage = { total: number; rows: CardRow[]; cursor?: string };
const keyFor = (item: CardRow) => item.id;
function Separator() {
  return <View style={[s.line, { marginLeft: 0 }]} />;
}

export default function Browse() {
  const { deck, name } = useLocalSearchParams<{ deck?: string; name?: string }>();
  const [text, query] = useState("");
  const [scope, filter] = useState(0);
  const [initial] = useState(pendingRead<CardPage>);
  const [result, show] = useState<CardPage>();
  const [error, fail] = useState("");
  const loadMore = useRef<(() => void) | undefined>(undefined);
  const term = text.trim();
  useFocusEffect(
    useCallback(() => {
      let active = true;
      let cursor: string | undefined;
      async function fetchPage() {
        if (!active) return;
        loadMore.current = undefined;
        try {
          const continuation = cursor;
          const raw = continuation
            ? await db.more(continuation)
            : await db.browse(term, scopes[scope], deck || null);
          const page: CardPage = JSON.parse(raw);
          if (!active) {
            if (page.cursor) void db.endSearch(page.cursor);
            return;
          }
          cursor = page.cursor;
          loadMore.current = cursor ? fetchPage : undefined;
          initial.resolve(page);
          startTransition(() => {
            fail("");
            show((previous) =>
              continuation && previous ? { ...page, rows: previous.rows.concat(page.rows) } : page,
            );
          });
        } catch (e) {
          if (active) fail(message(e));
        }
      }
      const timer = term ? setTimeout(fetchPage, 90) : undefined;
      if (!term) void fetchPage();
      return () => {
        active = false;
        clearTimeout(timer);
        loadMore.current = undefined;
        if (cursor) void db.endSearch(cursor);
      };
    }, [deck, term, scope, initial]),
  );
  const filterMenu = (
    <Stack.Toolbar.Menu
      accessibilityLabel={"Filter cards, " + labels[scope]}
      icon={scope ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"}
      tintColor={scope ? color.blue : undefined}
    >
      {labels.map((label, i) => (
        <Stack.Toolbar.MenuAction key={label} isOn={i === scope} onPress={() => filter(i)}>
          {label}
        </Stack.Toolbar.MenuAction>
      ))}
    </Stack.Toolbar.Menu>
  );
  return (
    <>
      <Stack.Screen
        options={{
          title: name || "Card browser",
        }}
      />
      <Stack.SearchBar
        placeholder="Search cards"
        placement={deck ? "stacked" : "automatic"}
        autoCapitalize="none"
        hideWhenScrolling={false}
        obscureBackground={false}
        hideNavigationBar={false}
        onChangeText={(event) => query(event.nativeEvent.text)}
        onCancelButtonPress={() => query("")}
      />
      {!deck && <Stack.Toolbar placement="left">{filterMenu}</Stack.Toolbar>}
      <Stack.Toolbar placement="right">
        {deck ? filterMenu : null}
        <Stack.Toolbar.Button
          icon="plus"
          accessibilityLabel="Add note"
          onPress={() => router.push({ pathname: "/editor", params: { deck: deck || undefined } })}
        />
      </Stack.Toolbar>
      {error ? (
        <LoadError error={error} />
      ) : (
        <Suspense fallback={<CardListLoading />}>
          <CardList
            initial={initial.promise}
            page={result}
            scope={scope}
            text={text}
            more={() => loadMore.current?.()}
            inDeck={!!deck}
          />
        </Suspense>
      )}
    </>
  );
}

function CardList({
  initial,
  page,
  scope,
  text,
  more,
  inDeck,
}: {
  initial: Promise<CardPage>;
  page?: CardPage;
  scope: number;
  text: string;
  more: () => void;
  inDeck: boolean;
}) {
  const result = page ?? use(initial);
  const renderRow = useCallback(
    ({ item }: { item: CardRow }) => <Row item={item} inDeck={inDeck} />,
    [inDeck],
  );
  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[s.page, { gap: 0 }]}
      style={s.screen}
      data={result.rows}
      keyExtractor={keyFor}
      onEndReachedThreshold={0.75}
      onEndReached={more}
      ListHeaderComponent={
        <View style={{ gap: 14, paddingBottom: 10 }}>
          <Text style={s.caption}>
            {scope ? labels[scope] + " · " : ""}
            {cards(result.total)}
          </Text>
        </View>
      }
      ListEmptyComponent={
        <View style={s.center}>
          <Icon name="rectangle.stack" size={38} tint={color.muted} />
          <Text style={s.heading}>{text || scope ? "No matching cards" : "No cards yet"}</Text>
          <Text style={s.sub}>
            {text || scope ? "Try another search or filter." : "Add a note to get started."}
          </Text>
        </View>
      }
      ItemSeparatorComponent={Separator}
      renderItem={renderRow}
    />
  );
}

const Row = memo(function Row({ item, inDeck }: { item: CardRow; inDeck: boolean }) {
  const path = item.deck.split(" › ");
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [s.item, { paddingHorizontal: 0, opacity: pressed ? 0.6 : 1 }]}
      onPress={() =>
        router.push({
          pathname: inDeck ? "/card-detail" : "/browse/card",
          params: { id: item.id },
        })
      }
    >
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={s.label} numberOfLines={2}>
          {item.title}
        </Text>
        <View style={[s.row, { gap: 9 }]}>
          <Cover name={path[0]} width={14} />
          <Text style={[s.caption, { flexShrink: 1 }]} numberOfLines={1} ellipsizeMode="head">
            {item.deck}
          </Text>
          <Text style={s.caption}>·</Text>
          <State queue={item.queue} />
        </View>
      </View>
      {item.marked && <Icon name="star.fill" tint={color.orange} size={16} />}
      <Icon name="chevron.right" tint={color.muted} size={14} />
    </Pressable>
  );
});

function CardListLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading cards"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
    </View>
  );
}
