import { GlassView } from "expo-glass-effect";
import { Pressable, StyleSheet, View } from "react-native";
import { Link, router } from "expo-router";
import type { ReactElement } from "react";
import { beginStudy, due, type Deck } from "./collection";
import { Icon, color, glassAvailable } from "./ui";
import { useDeckRoutes } from "./layout";

export function study(deck: Deck) {
  const session = beginStudy(deck.deckId);
  if (!session) return;
  router.push({
    pathname: "/review",
    params: { deck: deck.deckId, name: deck.name, session },
  });
}

interface DeckLinkProps {
  /** Deck in scope for this operation. */
  deck: Deck;
  /** Full deck path, including parent names. */
  path: string;
  /** Content rendered inside this component. */
  children: ReactElement;
}

export function DeckLink({ deck, path, children }: DeckLinkProps) {
  const routes = useDeckRoutes();
  const count = due(deck);
  return (
    <Link href={{ pathname: routes.deck, params: { id: deck.deckId } }} role="button" asChild push>
      <Link.Trigger>{children}</Link.Trigger>
      <Link.Menu>
        {count > 0 && (
          <Link.MenuAction icon="play.fill" title="Study now" onPress={() => study(deck)} />
        )}
        {!deck.filtered && (
          <Link.MenuAction
            icon="square.and.pencil"
            title="Add note"
            onPress={() => router.push({ pathname: "/editor", params: { deck: deck.deckId } })}
          />
        )}
        <Link.MenuAction
          icon="pencil"
          title="Edit deck"
          onPress={() => router.push({ pathname: "/deck-name", params: { id: deck.deckId, path } })}
        />
        <Link.MenuAction
          icon="rectangle.stack.badge.plus"
          title="New subdeck"
          onPress={() => router.push({ pathname: "/deck-name", params: { path: path + "::" } })}
        />
      </Link.Menu>
    </Link>
  );
}

interface EditCoverButtonProps {
  /** Deck in scope for this operation. */
  deck: Deck;
  /** Full deck path, including parent names. */
  path?: string;
  /** Content rendered inside this component. */
  children?: ReactElement;
}

export function EditCoverButton({ deck, path: suppliedPath, children }: EditCoverButtonProps) {
  const path = suppliedPath ?? deck.name;
  const diameter = children ? 28 : 36;
  return (
    <Pressable
      accessibilityLabel="Edit deck cover"
      accessibilityRole="button"
      hitSlop={children ? 4 : 8}
      onPress={() =>
        router.push({ pathname: "/deck-name", params: { id: deck.deckId, path, cover: "1" } })
      }
    >
      {children}
      <View
        style={[
          children && { position: "absolute", right: 0, bottom: 0 },
          {
            width: diameter,
            height: diameter,
            borderRadius: diameter / 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: glassAvailable ? "transparent" : color.surface,
          },
        ]}
      >
        {glassAvailable && (
          <GlassView
            isInteractive
            glassEffectStyle="regular"
            style={[StyleSheet.absoluteFill, { borderRadius: diameter / 2 }]}
          />
        )}
        <Icon name="pencil" tint={color.text} size={children ? 15 : 18} />
      </View>
    </Pressable>
  );
}
