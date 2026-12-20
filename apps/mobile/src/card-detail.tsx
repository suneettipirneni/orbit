import { DeckMark } from "./deck-mark";
import { RetainedAnswers } from "./retained-answers";
import { useDeletion } from "./use-deletion";
import { padContentWidth, useDeckRoutes, useStudyLayout } from "./layout";
import { useAsyncRead, type ReadResult } from "@orbit/react-hooks";
import { useSyncStatus } from "@orbit/sync-client/react";
import { router, Stack, useIsFocused, useLocalSearchParams } from "expo-router";
import { Suspense, use, useState } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { Button, Menu, ToolbarItem, Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { labelStyle, disabled, pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { DetailPane } from "./split";
import { grades } from "./collection";
import type { SFSymbol } from "expo-symbols";
import type { ReactNode } from "react";
import { study, type Detail } from "./collection";
import { ReadingCard } from "./face";
import { Count, Icon, Page, LoadError, Skeleton, State, color, gradeColors, s } from "./ui";

export function Card() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CardInspector id={id} />;
}
interface CardInspectorProps {
  /** Identifier for this card inspector. */
  id: string;
  /** Handles the deleted event. */
  onDeleted?: () => void;
}

export function CardInspector({ id, onDeleted }: CardInspectorProps) {
  const focused = useIsFocused();
  const { pad } = useStudyLayout();
  const revision = useSyncStatus((state) => state.revision ?? 0);
  const { source } = useAsyncRead(loadDetail, id, revision, { enabled: focused });
  return (
    <Suspense
      fallback={
        onDeleted && !pad ? (
          <DetailPane>
            <CardLoading />
          </DetailPane>
        ) : (
          <CardLoading />
        )
      }
    >
      <CardContent onDeleted={onDeleted} id={id} source={source} />
    </Suspense>
  );
}
async function loadDetail(id: string): Promise<Detail> {
  return await study.detail(id);
}
interface CardContentProps {
  /** Handles the deleted event. */
  onDeleted?: () => void;
  /** Identifier for this card content. */
  id: string;
  /** Read started by the owner for this view. */
  source: Promise<ReadResult<Detail>>;
}

export function CardContent({ id, source, onDeleted }: CardContentProps) {
  const { pending, remove: deleteNote } = useDeletion("note", onDeleted ?? router.back);
  const { pad } = useStudyLayout();
  const routes = useDeckRoutes();
  const result = use(source);
  if (result.error !== undefined) {
    const error = <LoadError error={result.error} />;
    return onDeleted && !pad ? <DetailPane>{error}</DetailPane> : error;
  }
  const detail = result.data;
  const noteID = detail?.draft.id;
  function remove() {
    if (!noteID) return;
    return deleteNote(noteID);
  }
  const edit = () => router.push({ pathname: "/editor", params: { card: id } });
  const showDeck = () =>
    router.navigate({ pathname: routes.deck, params: { id: detail.draft.deckID } });
  const body = (
    <Page maxWidth={pad ? padContentWidth : 720}>
      <SavedCard key={id} detail={detail} />
      <View style={[s.panel, s.pad]}>
        <Property icon="square.stack.3d.up" title="Deck">
          <DeckMark name={detail.deck} width={17} />
          <Text style={[s.body, { fontSize: 15, flexShrink: 1 }]}>
            {detail.deck?.replaceAll("::", " › ")}
          </Text>
        </Property>
        <Property icon="circle.dotted" title="State">
          <State queue={detail.queue} />
        </Property>
        {detail.interval > 0 && (
          <Property icon="calendar" title="Interval">
            <Text style={s.body}>
              {detail.interval} {detail.interval === 1 ? "day" : "days"}
            </Text>
          </Property>
        )}
        <Property icon="tag" title="Tags">
          {detail.draft.tags ? (
            detail.draft.tags.split(" ").map((t) => (
              <Text
                key={t}
                style={[
                  s.caption,
                  {
                    backgroundColor: color.raised,
                    paddingHorizontal: 7,
                    paddingVertical: 4,
                    borderRadius: 6,
                    overflow: "hidden",
                    color: color.text,
                  },
                ]}
              >
                {t}
              </Text>
            ))
          ) : (
            <Text style={s.sub}>None</Text>
          )}
        </Property>
      </View>

      <View style={[s.panel, s.pad]}>
        <View style={s.between}>
          <View style={[s.row, { gap: 7 }]}>
            <Text accessibilityRole="header" style={s.heading}>
              Review history
            </Text>
            <Count n={detail.reviews} />
          </View>
          <Text style={s.sub}>
            {detail.lapses} {detail.lapses === 1 ? "lapse" : "lapses"}
          </Text>
        </View>
        <RetainedAnswers key={id} cardId={id} />
        {!detail.history?.length && <Text style={s.sub}>No recorded reviews.</Text>}
        {detail.history?.map((entry) => {
          const time = new Date(entry.timestamp);
          return (
            <View
              key={entry.timestamp}
              style={[
                s.between,
                { borderBottomWidth: 0.5, borderColor: color.line, paddingBottom: 12 },
              ]}
            >
              <View style={[s.row, { gap: 7, flexWrap: "wrap" }]}>
                <Text style={[s.body, { fontSize: 14 }]}>
                  {time.toLocaleDateString("en", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </Text>
                <Text style={s.caption}>
                  {time.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}
                </Text>
              </View>
              <Text
                style={[
                  s.caption,
                  {
                    color: gradeColors[entry.rating - 1] ?? color.muted,
                    textTransform: "capitalize",
                  },
                ]}
              >
                {grades[entry.rating - 1] ?? "Manual"}
              </Text>
              <Text style={s.sub}>{(entry.milliseconds / 1000).toFixed(1)} s</Text>
            </View>
          );
        })}
        {detail.reviews > 30 && <Text style={s.sub}>Showing the latest 30 entries.</Text>}
      </View>
    </Page>
  );
  if (onDeleted && !pad)
    return (
      <DetailPane
        actions={
          <>
            <ToolbarItem placement="topBarTrailing">
              <Button
                label="Edit note"
                systemImage="pencil"
                modifiers={[labelStyle("iconOnly"), disabled(!noteID || pending)]}
                onPress={edit}
              />
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <Menu
                label="Card options"
                systemImage="ellipsis"
                modifiers={[labelStyle("iconOnly"), disabled(!noteID || pending)]}
              >
                <Button label="Show deck" systemImage="rectangle.stack" onPress={showDeck} />
                <Button
                  label="Delete note"
                  systemImage="trash"
                  role="destructive"
                  onPress={remove}
                />
              </Menu>
            </ToolbarItem>
          </>
        }
      >
        {body}
      </DetailPane>
    );
  return (
    <>
      {!onDeleted && (
        <Stack.Screen
          options={{
            title: "Card",
            headerTransparent: true,
          }}
        />
      )}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="pencil"
          accessibilityLabel="Edit note"
          onPress={edit}
          disabled={!noteID || pending}
        />
        <Stack.Toolbar.Menu
          icon="ellipsis"
          accessibilityLabel="Card options"
          disabled={!noteID || pending}
        >
          <Stack.Toolbar.MenuAction icon="rectangle.stack" onPress={showDeck}>
            Show deck
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="trash" destructive onPress={remove}>
            Delete note
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      {body}
    </>
  );
}
interface SavedCardProps {
  /** Additional information for this item. */
  detail: Detail;
}

export function SavedCard({ detail }: SavedCardProps) {
  const [side, setSide] = useState("Front");

  return (
    <View style={[s.panel, s.pad]}>
      {!!detail.noteType && (
        <Text style={s.caption}>
          {[detail.noteType, detail.template].filter(Boolean).join(" · ")}
        </Text>
      )}
      <Host style={{ width: "100%", height: 42 }}>
        <Picker
          label="Card preview"
          selection={side}
          onSelectionChange={setSide}
          modifiers={[pickerStyle("segmented")]}
        >
          {["Front", "Back", "Fields"].map((name) => (
            <Option key={name} modifiers={[tag(name)]}>
              {name}
            </Option>
          ))}
        </Picker>
      </Host>
      {side === "Fields" ? (
        detail.draft.fields.map((value, i) => (
          <View key={i} style={{ gap: 6 }}>
            <Text style={s.caption}>{detail.draft.labels[i]}</Text>
            <Text selectable style={s.body}>
              {value || "—"}
            </Text>
          </View>
        ))
      ) : (
        <ReadingCard face={detail.face} revealed={side === "Back"} compact />
      )}
    </View>
  );
}

interface PropertyProps {
  /** Symbol displayed alongside the label. */
  icon: SFSymbol;
  /** Heading shown to the user. */
  title: string;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function Property({ icon, title, children }: PropertyProps) {
  const stack = useWindowDimensions().fontScale > 1.4;
  return (
    <View style={stack ? { gap: 7 } : s.row}>
      <View style={[s.row, { width: stack ? undefined : 95, gap: 8 }]}>
        <Icon name={icon} tint={color.muted} size={15} />
        <Text style={s.sub}>{title}</Text>
      </View>
      <View style={[s.row, { flex: stack ? undefined : 1, gap: 7, flexWrap: "wrap" }]}>
        {children}
      </View>
    </View>
  );
}

export function CardLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading card"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="40%" height={18} />
      <Skeleton width="100%" height={184} />
      <Skeleton width="60%" height={20} />
      <Skeleton width="100%" height={112} />
    </View>
  );
}

export default Card;
