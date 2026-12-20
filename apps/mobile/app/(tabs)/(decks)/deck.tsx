import { deckIndex } from "../../../src/deck-index";
import { RefreshNotice } from "../../../src/refresh-notice";
import { useStudyLayout } from "../../../src/layout";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { DeckBody, useDeckActions } from "../../../src/deck-detail";
import { View } from "react-native";
import { Suspense } from "react";
import { useLibrary } from "../../../src/use-library";

import { LoadError, Skeleton, s } from "../../../src/ui";

export function DeckDetailScreen() {
  return (
    <Suspense fallback={<DeckLoading />}>
      <DeckDetail />
    </Suspense>
  );
}

export function DeckDetail() {
  const { pad } = useStudyLayout();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, refresh } = useLibrary();
  const deck = data ? deckIndex(data.decks).byId.get(id) : undefined;
  const { busy, share, confirmDelete } = useDeckActions(deck, router.back);
  if (!deck)
    return <LoadError error={error || (data ? "Deck no longer available." : "")} retry={refresh} />;
  const { path } = deck;
  return (
    <>
      <Stack.Screen options={{ title: pad ? deck.name : "Deck" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="Deck options" disabled={busy}>
          <Stack.Toolbar.MenuAction
            icon="pencil"
            onPress={() => router.push({ pathname: "/deck-name", params: { id, path } })}
          >
            Edit deck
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
      <DeckBody deck={deck} warning={error ? <RefreshNotice retry={refresh} /> : null} />
    </>
  );
}

export function DeckLoading() {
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

export default DeckDetailScreen;
