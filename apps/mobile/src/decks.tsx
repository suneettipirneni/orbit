import { useStudyLayout } from "./layout";
import { EditCoverButton, study } from "./deck-link";
import { useState } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { Svg, Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { Cover, OrbitPlanet } from "./artwork";
import { fannedWidth } from "./custom-cover";
import { coverColors } from "./cover-art";
import { cards, due, type Deck } from "./collection";
import {
  CardHeader,
  cardInset,
  inlineButtonWidth,
  pageInset,
  PhaseTotals,
  Button,
  PhaseBar,
  color,
  phaseCounts,
  s,
} from "./ui";

export { study } from "./deck-link";
interface GlowProps {
  /** Name identifying this glow. */
  name: string;
  /** Cover illustration and styling for this deck. */
  art: Deck["art"];
  /** Position the glow on the left edge. */
  left: boolean;
}

export function Glow({ name, art, left }: GlowProps) {
  const [color] = coverColors(name, art);
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        width: 395,
        height: 380,
        top: -108,
        ...(left ? { left: -145 } : { right: -145 }),
      }}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="halo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor={color} stopOpacity={0.22} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#halo)" />
      </Svg>
    </View>
  );
}
export function PlanetPair() {
  return (
    <View style={[s.row, { gap: 0, justifyContent: "center" }]} accessible={false}>
      <View style={{ transform: [{ rotate: "-14deg" }] }}>
        <Cover name="Geology" width={49} />
      </View>
      <OrbitPlanet />
      <View style={{ transform: [{ rotate: "10deg" }] }}>
        <Cover name="Archive" width={49} />
      </View>
    </View>
  );
}
interface SessionProps {
  /** Deck in scope for this operation. */
  deck: Deck;
  /** Full deck path, including parent names. */
  path?: string;
  /** Additional information for this item. */
  detail?: boolean;
}

export function Session({ deck, path: suppliedPath, detail = false }: SessionProps) {
  const path = suppliedPath ?? deck.name;
  const ready = due(deck);
  const { fontScale, width } = useWindowDimensions();
  const [pane, measure] = useState(0);
  const room = pane || width - pageInset * 2;
  const { pad } = useStudyLayout();
  const wide = room >= (pad ? 370 : 440);
  const sideBySide = pad && room >= 630 && fontScale <= 1.2;
  const start = ready > 0 && (
    <Button inline icon="play.fill" label="Start studying" press={() => study(deck)} />
  );
  const coverWidth = wide ? (room >= 440 ? 112 : 94) : room < 345 ? 72 : 90;
  const padding = wide ? 24 : cardInset;
  const gap = wide ? 24 : 12;
  // Reserve the full native button label and the fanned edges of the cover.
  const stack =
    !sideBySide &&
    (fontScale > 1.35 ||
      room < 2 * padding + gap + fannedWidth(coverWidth) + inlineButtonWidth(fontScale));
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ gap: 18, flexGrow: detail ? 0 : 1 }}
    >
      <View
        style={[
          s.row,
          s.panel,
          {
            padding,
            gap,
            flexDirection: sideBySide ? "row" : "row-reverse",
            justifyContent: "space-between",
            flexGrow: detail ? 0 : 1,
          },
          stack && { flexDirection: "column", alignItems: "flex-start" },
        ]}
      >
        <Glow left={sideBySide || stack} name={path} art={deck.art ?? deck.inheritedArt} />
        <EditCoverButton deck={deck} path={path}>
          {/* Recreate the native SVG at its new size after a background tab reflows. */}
          <Cover
            key={stack ? 64 : coverWidth}
            name={path}
            art={deck.art ?? deck.inheritedArt}
            width={stack ? 64 : coverWidth}
          />
        </EditCoverButton>
        <View
          style={[
            { flexShrink: 1, maxWidth: "100%", gap: 4, alignItems: "flex-start" },
            sideBySide && { flex: 1 },
          ]}
        >
          <Text
            maxFontSizeMultiplier={2}
            style={[s.sub, { fontWeight: "600", color: stack ? color.text : color.accent }]}
          >
            {detail ? cards(deck.totalIncludingChildren) + " total" : "Up next  ·  " + cards(ready)}
          </Text>
          <Text
            maxFontSizeMultiplier={2}
            style={[s.title, { fontSize: wide ? 32 : 28, letterSpacing: -0.7 }]}
          >
            {pad && detail ? cards(ready) + " ready" : deck.name}
          </Text>
          {start && !sideBySide && <View style={{ marginTop: 8, maxWidth: "100%" }}>{start}</View>}
          {!start && (
            <Text maxFontSizeMultiplier={2} style={s.sub}>
              {deck.totalIncludingChildren ? "All caught up" : "No cards yet"}
            </Text>
          )}
        </View>
        {sideBySide && start}
      </View>
      {detail && (
        <View style={[s.panel, s.pad]}>
          <CardHeader title="Available today">
            <Text style={s.label}>{ready}</Text>
          </CardHeader>
          <PhaseBar counts={phaseCounts(deck)} total={deck.totalIncludingChildren} />
          <PhaseTotals counts={phaseCounts(deck)} />
        </View>
      )}
    </View>
  );
}
