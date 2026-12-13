import { useButtonAction } from "@orbit/react-hooks";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { shareAsync } from "expo-sharing";
import { Alert, Pressable, Text, View } from "react-native";
import { Suspense } from "react";
import { cards, db, flatten, report, useDeckTree } from "../../../src/collection";
import { DeckList, Session } from "../../../src/decks";
import { Icon, LoadError, Skeleton, color, s } from "../../../src/ui";

export default function DeckDetailScreen() {
  return (
    <Suspense fallback={<DeckLoading />}>
      <DeckDetail />
    </Suspense>
  );
}

function DeckDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, refresh } = useDeckTree();
  const { pending: busy, run } = useButtonAction();
  const deck = flatten(data ?? []).find((d) => d.deckId === id);
  if (!deck || error)
    return <LoadError error={error || (data ? "Deck no longer available." : "")} retry={refresh} />;
  const { path, totalIncludingChildren } = deck;
  function share() {
    run(async (signal) => {
      try {
        const file = await db.exportDeck(id);
        if (!signal.aborted) await shareAsync(file);
      } catch (e) {
        report(e);
      }
    });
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
          onPress: () =>
            run((signal) =>
              db.deleteDeck(id).then(() => {
                if (!signal.aborted) router.back();
              }, report),
            ),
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
      <DeckList
        decks={deck.children}
        parent={path + "::"}
        header={
          <>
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
            {!!deck.children.length && <Text style={s.heading}>Subdecks</Text>}
          </>
        }
      />
    </>
  );
}

function DeckLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading deck"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="50%" height={24} />
      <Skeleton width="100%" height={120} />
      <Skeleton width="65%" height={18} />
      <Skeleton width="50%" height={18} />
    </View>
  );
}
