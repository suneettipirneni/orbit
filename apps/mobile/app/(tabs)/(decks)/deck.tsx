import { Stack, router, useLocalSearchParams } from "expo-router";
import { shareAsync } from "expo-sharing";
import { Alert, Pressable, Text, View } from "react-native";
import { useState } from "react";
import { cards, db, flatten, report, useLibrary } from "../../../src/collection";
import { DeckList, Session } from "../../../src/decks";
import { Icon, Page, Pending, color, s } from "../../../src/ui";

export default function DeckDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, refresh } = useLibrary();
  const [busy, setBusy] = useState(false);
  const deck = flatten(data?.decks ?? []).find((d) => d.deckId === id);
  if (!deck || error)
    return <Pending error={error || (data ? "Deck no longer available." : "")} retry={refresh} />;
  const { path, totalIncludingChildren } = deck;
  async function share() {
    setBusy(true);
    try {
      await shareAsync(await db.exportDeck(id));
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function confirmDelete() {
    Alert.alert(
      "Delete " + path + "?",
      "This removes its subdecks and " +
        cards(totalIncludingChildren) +
        ". Cards in filtered decks return to their home decks.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => db.deleteDeck(id).then(() => router.back(), report),
        },
      ],
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: "Deck" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="Deck options" disabled={busy}>
          <Stack.Toolbar.MenuAction
            icon="pencil"
            onPress={() => router.push({ pathname: "/deck-name", params: { id, path } })}
          >
            Rename deck
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="rectangle.stack.badge.plus"
            onPress={() => router.push({ pathname: "/deck-name", params: { path: path + "::" } })}
          >
            New subdeck
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="square.and.arrow.up" onPress={share}>
            Export with schedule
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="trash" destructive onPress={confirmDelete}>
            Delete deck
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Page>
        {path.includes("::") && (
          <Text style={s.sub}>{path.split("::").slice(0, -1).join(" › ")}</Text>
        )}
        <Session deck={deck} path={path} detail />
        <View style={s.panel}>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [s.item, pressed && { backgroundColor: color.raised }]}
            onPress={() =>
              router.push({ pathname: "/cards", params: { deck: id, name: deck.name } })
            }
          >
            <Icon name="rectangle.stack" />
            <Text style={[s.body, { flex: 1 }]}>Browse cards</Text>
            <Text style={s.sub}>{totalIncludingChildren}</Text>
            <Icon name="chevron.right" size={13} tint={color.muted} />
          </Pressable>
          {!deck.filtered && (
            <>
              <View style={[s.line, { marginLeft: 52 }]} />
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [s.item, pressed && { backgroundColor: color.raised }]}
                onPress={() => router.push({ pathname: "/editor", params: { deck: id } })}
              >
                <Icon name="plus" />
                <Text style={[s.link, { flex: 1 }]}>Add note</Text>
              </Pressable>
            </>
          )}
        </View>
        {!!deck.children.length && (
          <View style={{ gap: 12 }}>
            <Text style={s.heading}>Subdecks</Text>
            <DeckList decks={deck.children} parent={path + "::"} />
          </View>
        )}
      </Page>
    </>
  );
}
