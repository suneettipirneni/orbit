import { deckIndex } from "./deck-index";
import { usePreference } from "./preferences";
import { padContentWidth, useStudyLayout } from "./layout";
import { Button, List, Menu, Section, Text, ToolbarItem } from "@expo/ui/swift-ui";
import {
  badge,
  disabled,
  labelStyle,
  listStyle,
  tag,
  accessibilityAddTraits,
} from "@expo/ui/swift-ui/modifiers";
import { View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";

import { type Library, due } from "./collection";
import { Page } from "./ui";

import { DetailPane, StudySplit } from "./split";
import { DeckBody, useDeckActions } from "./deck-detail";
import { StudyQueue, RecentCards } from "./worklist";
import { Today } from "./today";
import { Outlook } from "./outlook";

interface LibrarySplitProps {
  /** Items included in the current selection. */
  selection: string;
  /** Reports the chosen item to the owner. */
  select: (id: string) => void;
  /** Handles the delete event. */
  onDelete: () => void;
  /** Snapshot used to render the library split. */
  data: Library;
  /** Search expression used to select matching records. */
  query: string;
  /** Applies the submitted search expression. */
  onSearch: (value: string) => void;
  /** Whether the requested operation is currently possible. */
  available: boolean;
  /** Narrows the results to matching items. */
  filter: (value: boolean) => void;
  /** Reports the selected item to the owner. */
  pick: () => void;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Content shown before the main controls. */
  lead: ReactNode;
  /** Non-blocking issue to show alongside the result. */
  warning: ReactNode;
  /** Representative example shown before applying the change. */
  sample: ReactNode;
}

export function LibrarySplit({
  data,
  query,
  onSearch,
  available,
  filter,
  pick,
  busy,
  lead,
  warning,
  sample,
  selection,
  select,
  onDelete,
}: LibrarySplitProps) {
  const [expanded, expand] = useState(true);

  const { rows: decks, byId } = deckIndex(data.decks);
  const selected = byId.get(selection);
  const active = selected?.deckId ?? "today";
  const row = (id: string) => [
    tag(id),
    ...(id === active ? [accessibilityAddTraits(["isSelected"])] : []),
  ];
  const actions = useDeckActions(selected, onDelete);
  const needle = query.trim().toLowerCase();
  const visible = decks.filter(
    (d) => (!available || due(d)) && d.path.toLowerCase().includes(needle),
  );
  const add = (
    <ToolbarItem placement="topBarTrailing">
      <Menu
        label="Add or import"
        systemImage="plus"
        modifiers={[labelStyle("iconOnly"), disabled(busy)]}
      >
        <Button
          label="Add note"
          systemImage="square.and.pencil"
          onPress={() => router.push({ pathname: "/editor", params: { deck: selected?.deckId } })}
        />
        <Button
          label="New deck"
          systemImage="rectangle.stack.badge.plus"
          onPress={() => router.push("/deck-name")}
        />
        <Button label="Import deck" systemImage="tray.and.arrow.down" onPress={pick} />
      </Menu>
    </ToolbarItem>
  );
  return (
    <StudySplit
      title="Decks"
      prompt="Find decks"
      query={query}
      onSearch={onSearch}
      selected={!!selected}
      onBack={() => select("today")}
      actions={
        <>
          <ToolbarItem placement="topBarTrailing">
            <Menu
              label="Filter decks"
              systemImage={
                available ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"
              }
              modifiers={[labelStyle("iconOnly")]}
            >
              <Button
                label="All decks"
                systemImage={!available ? "checkmark" : undefined}
                onPress={() => filter(false)}
              />
              <Button
                label="Available today"
                systemImage={available ? "checkmark" : undefined}
                onPress={() => filter(true)}
              />
            </Menu>
          </ToolbarItem>
          {add}
        </>
      }
      sidebar={
        <List selection={[active]} modifiers={[listStyle("sidebar")]}>
          <Button
            label="Today"
            systemImage="sun.max"
            onPress={() => select("today")}
            modifiers={row("today")}
          />
          <Section
            title={available ? "Available today" : "Decks"}
            isExpanded={expanded || !!query}
            onIsExpandedChange={expand}
          >
            <List.ForEach data={visible} keyExtractor={(deck) => deck.deckId} recycling={false}>
              {({ item: deck }) => (
                <Button
                  label={deck.path.replaceAll("::", " › ")}
                  systemImage="rectangle.stack"
                  onPress={() => select(deck.deckId)}
                  modifiers={[...row(deck.deckId), badge(String(due(deck) || ""))]}
                />
              )}
            </List.ForEach>
            {!visible.length && <Text>No matching decks</Text>}
          </Section>
        </List>
      }
    >
      <DetailPane
        actions={
          <>
            {selected && (
              <ToolbarItem placement="topBarTrailing">
                <Menu
                  label="Deck options"
                  systemImage="ellipsis"
                  modifiers={[labelStyle("iconOnly"), disabled(actions.busy)]}
                >
                  <Button
                    label="Edit deck"
                    systemImage="pencil"
                    onPress={() =>
                      router.push({
                        pathname: "/deck-name",
                        params: { id: selected.deckId, path: selected.path },
                      })
                    }
                  />
                  <Button
                    label="New subdeck"
                    systemImage="rectangle.stack.badge.plus"
                    onPress={() =>
                      router.push({
                        pathname: "/deck-name",
                        params: { path: selected.path + "::" },
                      })
                    }
                  />
                  <Button
                    label="Export with schedule"
                    systemImage="square.and.arrow.up"
                    onPress={actions.share}
                  />
                  <Button
                    label="Delete deck"
                    systemImage="trash"
                    role="destructive"
                    onPress={actions.confirmDelete}
                  />
                </Menu>
              </ToolbarItem>
            )}
          </>
        }
      >
        {selected ? (
          <DeckBody key={selected.deckId} deck={selected} warning={warning} />
        ) : (
          <LibraryOverview data={data} lead={lead} sample={sample} select={select} />
        )}
      </DetailPane>
    </StudySplit>
  );
}

interface LibraryOverviewProps {
  /** Snapshot used to render the library overview. */
  data: Library;
  /** Content shown before the main controls. */
  lead: ReactNode;
  /** Representative example shown before applying the change. */
  sample: ReactNode;
  /** Reports the chosen item to the owner. */
  select: (id: string) => void;
}

export function LibraryOverview({ data, lead, sample, select }: LibraryOverviewProps) {
  const showRecent = usePreference("recent");
  const { pad } = useStudyLayout();
  const { fontScale } = useWindowDimensions();
  const [width, measure] = useState(0);
  const populated = data.decks.some((deck) => deck.totalIncludingChildren > 0);
  const columns = populated && width >= 790 && fontScale <= 1.15;
  // Keep identities stable as the sidebar changes the available reading width.
  // Paired panels stretch to the taller item without fixing their heights.
  const cell = columns ? { width: (width - 20) / 2 } : undefined;
  const progress = (
    <View key="progress" style={cell}>
      <Today data={data} expanded={pad} />
    </View>
  );
  const outlook = (
    <View key="outlook" style={cell}>
      <Outlook data={data} expanded={pad} />
    </View>
  );
  const recent = showRecent && (
    <View key="recent" style={cell}>
      <RecentCards />
    </View>
  );
  const queue = <StudyQueue key="queue" decks={data.decks} open={select} />;
  return (
    <Page maxWidth={pad && populated ? padContentWidth : 720}>
      <View
        onLayout={(event) => measure(event.nativeEvent.layout.width)}
        style={columns ? { flexDirection: "row", flexWrap: "wrap", gap: 20 } : { gap: 24 }}
      >
        <View style={cell}>{lead}</View>
        {sample}
        {populated && [progress, queue, outlook, recent]}
      </View>
    </Page>
  );
}
