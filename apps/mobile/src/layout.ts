import { createContext, useContext } from "react";
import { Platform, useWindowDimensions } from "react-native";

export const padContentWidth = 1400;

// Preserve the originating tab and its back stack when drilling into a deck.
export const InDeckLibrary = createContext(false);
const home = { deck: "/deck", cards: "/cards", card: "/card-detail" } as const;
const library = {
  deck: "/library/deck",
  cards: "/library/cards",
  card: "/library/card-detail",
} as const;
export function useDeckRoutes() {
  return useContext(InDeckLibrary) ? library : home;
}

export function useStudyLayout() {
  const { width, height } = useWindowDimensions();
  const wide = width >= 640 && height >= 530;
  const pad = Platform.OS === "ios" && Platform.isPad;
  return { width, wide, pad };
}
