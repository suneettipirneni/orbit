import { File } from "expo-file-system";
import type { ReactNode } from "react";
import { useDeletion } from "./use-deletion";
import { useDeckRoutes } from "./layout";
import { useButtonAction, withCleanup } from "@orbit/react-hooks";
import { router } from "expo-router";
import { shareAsync } from "expo-sharing";
import { Pressable, Text, View } from "react-native";
import { db, report } from "./collection";
import { RecentCards } from "./worklist";
import { DeckList } from "./deck-list";
import { Session } from "./decks";
import { CardHeader, Icon, color, s } from "./ui";

import type { NamedDeck } from "./deck-index";

export function useDeckActions(deck: NamedDeck | undefined, onDelete: () => void) {
  const deletion = useDeletion("deck", onDelete);
  const { pending: busy, run } = useButtonAction();

  function share() {
    if (!deck) return;
    const id = deck.deckId;
    run(async (signal) => {
      try {
        const file = new File(await db.exportDeck(id));
        await withCleanup(
          async () => {
            if (!signal.aborted) await shareAsync(file.uri);
          },
          () => {
            // Each export has a dedicated temporary folder, including on cancel.
            if (file.parentDirectory.name.startsWith("orbit-export-"))
              file.parentDirectory.delete();
          },
        );
      } catch (e) {
        report(e);
      }
    });
  }
  function confirmDelete() {
    if (!deck) return;
    return deletion.remove(deck.deckId);
  }

  return { busy: busy || deletion.pending, share, confirmDelete };
}

interface DeckBodyProps {
  /** Deck in scope for this operation. */
  deck: NamedDeck;
  /** Non-blocking issue to show alongside the result. */
  warning?: ReactNode;
}

export function DeckBody({ deck, warning }: DeckBodyProps) {
  const routes = useDeckRoutes();
  const { deckId: id, path, totalIncludingChildren } = deck;
  return (
    <DeckList
      decks={deck.children}
      parent={path}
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
