import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { cards, db, message, type CardRow } from "./collection";
import { Cover } from "./artwork";
import { Icon, Pending, State, color, s } from "./ui";

const labels = ["All cards", "Due", "New", "Marked"];
const scopes = ["", "is:due", "is:new", "tag:marked"];
const pageSize = 60;
export default function Browse() {
  const { deck, name } = useLocalSearchParams<{ deck?: string; name?: string }>();
  const [text, query] = useState("");
  const [scope, filter] = useState(0);
  const [ids, found] = useState<string[]>();
  const [rows, show] = useState<CardRow[]>([]);
  const [limit, setLimit] = useState(pageSize);
  const [error, fail] = useState("");
  useFocusEffect(
    useCallback(() => {
      let current = true;
      const timer = setTimeout(
        async () => {
          try {
            const result = await db.search(text.trim(), scopes[scope], deck || null);
            if (current) {
              fail("");
              show([]);
              setLimit(pageSize);
              found(result);
            }
          } catch (e) {
            if (current) fail(message(e));
          }
        },
        text ? 180 : 0,
      );
      return () => {
        current = false;
        clearTimeout(timer);
      };
    }, [deck, text, scope]),
  );
  useEffect(() => {
    if (!ids || rows.length >= limit || rows.length >= ids.length) return;
    let current = true;
    db.page(ids.slice(rows.length, limit)).then(
      (raw) => {
        if (current) {
          const page: CardRow[] = JSON.parse(raw);
          if (!page.length) {
            setLimit(rows.length);
            return;
          }
          show((previous) => [...previous, ...page]);
        }
      },
      (e) => {
        if (current) fail(message(e));
      },
    );
    return () => {
      current = false;
    };
  }, [ids, limit, rows.length]);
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
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.page, { gap: 0 }]}
        style={s.screen}
        data={error ? [] : rows}
        keyExtractor={(item) => item.id}
        onEndReached={() => {
          if (rows.length === limit) setLimit((n) => n + pageSize);
        }}
        ListHeaderComponent={
          <View style={{ gap: 14, paddingBottom: 10 }}>
            {ids && !error && (
              <Text style={s.caption}>
                {scope ? labels[scope] + " · " : ""}
                {cards(ids.length)}
              </Text>
            )}
          </View>
        }
        ListEmptyComponent={
          error || !ids || ids.length ? (
            <Pending error={error} />
          ) : (
            <View style={s.center}>
              <Icon name="rectangle.stack" size={38} tint={color.muted} />
              <Text style={s.heading}>{text || scope ? "No matching cards" : "No cards yet"}</Text>
              <Text style={s.sub}>
                {text || scope ? "Try another search or filter." : "Add a note to get started."}
              </Text>
            </View>
          )
        }
        ItemSeparatorComponent={() => <View style={[s.line, { marginLeft: 0 }]} />}
        renderItem={({ item }) => {
          const path = item.deck.split(" › ");
          return (
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [
                s.item,
                { paddingHorizontal: 0, opacity: pressed ? 0.6 : 1 },
              ]}
              onPress={() =>
                router.push({
                  pathname: deck ? "/card-detail" : "/browse/card",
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
                  <Text
                    style={[s.caption, { flexShrink: 1 }]}
                    numberOfLines={1}
                    ellipsizeMode="head"
                  >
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
        }}
      />
    </>
  );
}
