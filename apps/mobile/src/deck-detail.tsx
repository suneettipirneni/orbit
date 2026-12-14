import type { ReactNode } from "react";
import { useCollectionWrite } from "./use-collection-write";
import { useDeckRoutes } from "./layout";
import { useButtonAction } from "@orbit/react-hooks";
import { router } from "expo-router";
import { shareAsync } from "expo-sharing";
import { Alert, Pressable, Text, View } from "react-native";
import { cards, db, report, type Deck } from "./collection";
import { RecentCards } from "./worklist";
import { DeckList, Session } from "./decks";
import { CardHeader, Icon, color, s } from "./ui";

type NamedDeck = Deck & { path: string };

export function useDeckActions(deck: NamedDeck | undefined, onDelete: () => void) {
  const write = useCollectionWrite();
  const { pending: busy, run } = useButtonAction();

  function share() {
    if (!deck) return;
    const id = deck.deckId;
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
    if (!deck) return;
    const { deckId: id, path, totalIncludingChildren } = deck;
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
              write(() => db.deleteDeck(id)).then(() => {
                if (!signal.aborted) onDelete();
              }, report),
            ),
        },
      ],
    );
  }

  return { busy, share, confirmDelete };
}

export function DeckBody({ deck, warning }: { deck: NamedDeck; warning?: ReactNode }) {
  const routes = useDeckRoutes();
  const { deckId: id, path, totalIncludingChildren } = deck;
  return (
    <DeckList
      decks={deck.children}
      parent={path + "::"}
      listHeader={<CardHeader inset title="Subdecks" />}
      header={
        <>
          {warning}
          {path.includes("::") && (
            <Text style={s.sub}>{path.split("::").slice(0, -1).join(" › ")}</Text>
          )}
          <Session deck={deck} path={path} detail />
          <View style={s.panel}>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [s.item, pressed && { backgroundColor: color.raised }]}
              onPress={() =>
                router.push({ pathname: routes.cards, params: { deck: id, name: deck.name } })
              }
            >
              <Icon name="rectangle.stack" />
              <Text style={[s.body, { flex: 1 }]}>Browse cards</Text>
              <Text style={s.sub}>{totalIncludingChildren}</Text>
              <Icon name="chevron.right" size={13} tint={color.muted} />
            </Pressable>
            {!deck.filtered && (
              <>
                <View style={[s.line, { marginLeft: 54 }]} />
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
          {!!totalIncludingChildren && <RecentCards deck={deck} />}
        </>
      }
    />
  );
}
