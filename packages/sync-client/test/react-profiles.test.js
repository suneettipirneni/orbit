import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement } from "react";
import { renderToString } from "react-dom/server";
import { createSyncClient } from "@orbit/sync-client";
import {
  SyncProvider,
  useProfilePause,
  useLazyQuery,
  useMutation,
  useSyncClient,
  useSyncQuery,
} from "@orbit/sync-client/react";
import { mount } from "./react/root.js";

test("changing profiles isolates pending actions and closes menus without discarding warm data", async (t) => {
  const second = createSyncClient();
  t.after(() => second.dispose());
  const save = Promise.withResolvers();
  let action, menu;
  let loads = 0;
  function Screen() {
    const profile = useSyncClient() === second ? "second" : "first";
    action = useMutation(() => save.promise);
    menu = useLazyQuery({ key: "menu", load: () => ++loads });
    return [
      profile,
      action.pending ? "saving" : (action.error?.message ?? "ready"),
      menu.data,
    ].join("/");
  }
  const { client, render, text } = await mount(t, Screen);
  await act(async () => menu.open());
  // Replacing the transport or backgrounding the same profile must
  // leave its open controls intact.
  await render({ active: false });
  assert.equal(text(), "first/ready/1");
  await render({ active: true, adapter: { step: () => new Promise(() => {}) } });
  assert.equal(text(), "first/ready/1");
  let result;
  await act(async () => {
    result = action.run();
  });
  assert.equal(text(), "first/saving/1");
  await render({ client: second });
  assert.equal(text(), "second/ready/");
  await act(async () => {
    save.reject(Error("first profile error"));
    await assert.rejects(result, /first profile error/);
  });
  assert.equal(text(), "second/ready/");
  await render({ client });
  assert.equal(text(), "first/ready/");
  assert.equal(client.preload({ key: "menu", load: () => assert.fail() }).getSnapshot(), 1);
  assert.equal(loads, 1);
});

test("retry during Suspense keeps one local read for React and imperative consumers", async (t) => {
  const source = Promise.withResolvers();
  const signals = [];
  const query = {
    key: "library",
    load(signal) {
      signals.push(signal);
      return source.promise;
    },
  };
  function Screen() {
    return useSyncQuery(query);
  }
  const { client, text, caught } = await mount(t, Screen);
  assert.equal(text(), "Reading");
  const reader = client.read(query);
  const retry = client.retry(query);
  const again = client.retry(query);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);
  await act(async () => {
    source.resolve("available");
    await Promise.all([retry, again]);
    assert.equal(await reader, "available");
  });
  assert.equal(text(), "available");
  assert.deepEqual(caught, []);
});

test("a lazy menu belongs to the selected key and ignores errors from an earlier open", async (t) => {
  let key = "one",
    menu;
  const slow = Promise.withResolvers();
  function Screen() {
    menu = useLazyQuery({ key, load: key === "one" ? () => slow.promise : () => key });
    return menu.data ?? "closed";
  }
  const { render, text } = await mount(t, Screen);
  let opening;
  await act(async () => {
    opening = menu.open();
  });
  key = "two";
  await render();
  await act(async () => menu.open());
  assert.equal(text(), "two");
  await act(async () => {
    slow.reject(Error("unavailable"));
    await assert.rejects(opening, /unavailable/);
  });
  assert.equal(text(), "two");
  key = "three";
  await render();
  assert.equal(text(), "closed");
  key = "two";
  await render();
  assert.equal(text(), "closed");
});

test("missing provider and missing pause control identify the required binding", (t) => {
  function Reader() {
    useSyncClient();
    return null;
  }
  function PauseButton() {
    useProfilePause();
    return null;
  }
  assert.throws(() => renderToString(createElement(Reader)), /Mount SyncProvider/);
  const client = createSyncClient();
  t.after(() => client.dispose());
  assert.throws(
    () => renderToString(createElement(SyncProvider, { client }, createElement(PauseButton))),
    /profile pause control/,
  );
});
