import "./loader.js";
import { device, Platform } from "./platform.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement as h, Suspense } from "react";
import { create, act } from "react-test-renderer";
import { after } from "node:test";
import assert from "node:assert/strict";
import { openCollection } from "@orbit/anki.js";
import { SyncProvider } from "@orbit/sync-client/react";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const folder = mkdtempSync(join(tmpdir(), "orbit-mobile-"));
const db = openCollection(join(folder, "collection.anki2"), { create: true });
after(() => {
  db.close();
  rmSync(folder, { force: true, recursive: true });
});
db.invoke("OrbitStudyStorage", { folder, paired: false });
device.module = {
  studyMedia: "file:///collection.media/",
  async study(request) {
    return JSON.stringify(db.invoke("OrbitStudy", { ...JSON.parse(request), paired: false }));
  },
  addListener(event, callback) {
    if (event === "onTablesChanged") device.changed = callback;
    if (event === "onHomeReview") {
      device.onHomeReview = callback;
      return { remove: () => delete device.onHomeReview };
    }
    return { remove() {} };
  },
  hasOrbitProfile: () => false,
  ownsOrbit: () => false,
  orbitAccountOrigin: () => null,
  orbitPause: async () => false,
  homeReview(activity, page) {
    device.home = page ? { activity, ...JSON.parse(page) } : null;
  },
  watchPresentation: async () => {},
  reviewActivity: (...args) => device.activity.push(args),
  reviewMediaReady: async () => true,
};
export const { study, reviewer } = await import("../src/collection.ts");
export const id = JSON.parse(await study.submitDeck("Fieldwork::Rocks", null, null, null));
await study.submitNote(
  JSON.stringify({
    deckID: id,
    labels: ["Front", "Back"],
    fields: ["Basalt", "Igneous"],
    tags: "field::sample",
  }),
  null,
);
const { syncClient, mobilePause } = await import("../src/sync.ts");
after(() => syncClient.dispose());
const { LibraryScreen } = await import("../src/library-screen.tsx");

export const [card] = await study.matchingCards("tag:field");
const components = {
  library: LibraryScreen,
  field: (await import("../src/field-recovery.tsx")).FieldRecovery,
  notice: (await import("../src/sync-notice.tsx")).SyncNotice,
  deckStack: (await import("../app/(tabs)/(decks)/_layout.tsx")).default,
  libraryStack: (await import("../app/(tabs)/library/_layout.tsx")).default,
  statsStack: (await import("../app/(tabs)/statistics/_layout.tsx")).default,
  browseStack: (await import("../app/(tabs)/browse/_layout.tsx")).default,
  deckLibrary: (await import("../app/(tabs)/library/index.tsx")).default,
  tabs: (await import("../app/(tabs)/_layout.tsx")).default,
  root: (await import("../app/_layout.tsx")).default,
  timeline: (await import("../src/time-machine.tsx")).TimeMachine,
  attachments: (await import("../app/attachment-history.tsx")).default,
  conflicts: (await import("../app/conflicts.tsx")).default,
  deckDetail: (await import("../app/(tabs)/(decks)/deck.tsx")).default,
  browse: (await import("../src/browser.tsx")).default,
  detail: (await import("../src/card-detail.tsx")).default,
  editor: (await import("../app/editor.tsx")).default,
  deck: (await import("../app/deck-name.tsx")).default,
  review: (await import("../app/review.tsx")).default,
  statistics: (await import("../app/(tabs)/statistics/index.tsx")).default,
  sync: (await import("../app/orbit-sync.tsx")).default,
};
export async function mount(t, name, params = {}, width = 390, props = {}) {
  Object.assign(device, { params, width, routes: [], alerts: [] });
  Platform.isPad = width >= 768;
  let view;
  const renderScreen = () =>
    h(
      SyncProvider,
      { client: syncClient, pause: mobilePause },
      h(Suspense, { fallback: "Loading" }, h(components[name], props)),
    );
  await act(async () => {
    view = create(renderScreen());
  });
  const resize = (width, height) =>
    act(async () => {
      Object.assign(device, { width, height });
      view.update(renderScreen());
    });
  t.after(() => act(async () => view.unmount()));
  const all = (type) => view.root.findAllByType(type);
  const text = () =>
    all("Text")
      .map((n) =>
        [n.props.children]
          .flat()
          .filter((v) => typeof v === "string" || typeof v === "number")
          .join(""),
      )
      .filter(Boolean)
      .join("|");
  async function press(label) {
    const button = view.root.findAll(
      (n) =>
        typeof n.type === "string" &&
        typeof n.props.onPress === "function" &&
        ([n.props.accessibilityLabel, n.props.label, n.props.title, n.props.children].includes(
          label,
        ) ||
          n.findAllByType("Text").some((item) => [item.props.children].flat().join("") === label) ||
          n.findAllByType("Label").some((item) => item.props.title === label)),
    )[0];
    assert.ok(button, "Missing button " + label + " in " + text().slice(0, 160));
    assert.ok(!button.props.disabled, label + " is disabled");
    await act(async () => {
      await button.props.onPress();
    });
  }
  const change = (placeholder, value) =>
    act(async () =>
      all("TextInput")
        .find((input) => input.props.placeholder === placeholder)
        .props.onChangeText(value),
    );
  return { view, all, press, change, text, resize };
}
