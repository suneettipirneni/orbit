import assert from "node:assert/strict";
import test from "node:test";
import { act, Component, createElement } from "react";
import { createProfilePause } from "@orbit/sync-client";
import {
  useSyncQuery,
  useQuerySnapshot,
  useLiveQuery,
  useQueryError,
  useSyncClient,
  useLazyQuery,
  useSyncStatus,
  useMediaStatus,
  useSyncPaused,
  usePendingNotice,
  useProfilePause,
  useAttachmentRevision,
  useMutation,
} from "@orbit/sync-client/react";
import { mount } from "./react/root.js";

test("two readers share one cold read and retain content through a failed peer refresh", async (t) => {
  let source = Promise.withResolvers();
  // An incorrect retry can still paint the right text while React
  // reports a missing use() or an unstable promise to the console.
  const errors = t.mock.method(console, "error");
  let reads = 0;
  const query = {
    key: "inventory",
    dependencies: ["items"],
    load: () => {
      reads++;
      return source.promise;
    },
  };
  function Screen() {
    const client = useSyncClient();
    const name = useSyncQuery(query, (row) => row.name);
    const page = client.preload(query);
    const row = useLiveQuery(page);
    const failure = useQueryError(page);
    return [name, row.count, failure?.message].join("/");
  }
  const { client, text } = await mount(t, Screen);
  assert.equal(text(), "Reading");
  await act(async () => source.resolve({ name: "box", count: 1 }));
  assert.equal(text(), "box/1/");
  assert.equal(reads, 1);

  source = Promise.withResolvers();
  await act(async () => {
    client.invalidate(["items"]);
  });
  assert.equal(text(), "box/1/");
  await act(async () => source.reject(Error("locked")));
  assert.equal(text(), "box/1/locked");
  source = Promise.withResolvers();
  await act(async () => {
    client.invalidate(["items"]);
    source.resolve({ name: "bag", count: 2 });
  });
  assert.equal(text(), "bag/2/");
  assert.equal(reads, 3);
  assert.equal(errors.mock.callCount(), 0);
});

test("inline queries follow the selected key without suspending or reviving late data", async (t) => {
  const first = Promise.withResolvers();
  let key = null;
  let loads = 0;
  function Screen() {
    const { data, error } = useQuerySnapshot(
      key === null
        ? null
        : {
            key,
            refreshWhenInactive: false,
            dependencies: ["catalog"],
            load: () => {
              loads++;
              if (key === "first") return first.promise;
              if (loads === 3) throw Error("offline");
              return "second";
            },
          },
    );
    return error?.message ?? data ?? "typing";
  }
  const { render, text, fallbacks, client } = await mount(t, Screen);
  assert.equal(loads, 0);
  key = "first";
  await render();
  assert.equal(text(), "typing");
  key = "second";
  await render();
  await act(async () => first.resolve("late"));
  assert.equal(text(), "second");
  assert.equal(loads, 2);
  await act(async () => client.invalidate(["catalog"]));
  assert.equal(text(), "offline");
  key = null;
  await render();
  assert.equal(text(), "typing");
  assert.equal(fallbacks(), 0);
});

test("a dismissed or failed menu stays closed when its cache later receives data", async (t) => {
  let source = Promise.withResolvers();
  const query = { key: "menu", load: () => source.promise };
  let menu;
  function Screen() {
    menu = useLazyQuery(query);
    return menu.data ?? "closed";
  }
  const { text, client } = await mount(t, Screen);
  let opening;
  await act(async () => {
    opening = menu.open();
  });
  await act(async () => {
    menu.close();
    source.resolve("late");
    await opening;
  });
  assert.equal(text(), "closed");
  await act(async () => {
    await menu.open();
  });
  assert.equal(text(), "late");
  await act(async () => menu.close());
  query.key = "new";
  source = Promise.withResolvers();
  await act(async () => {
    const attempt = menu.open();
    source.reject(Error("missing"));
    await assert.rejects(attempt, /missing/);
  });
  source = Promise.withResolvers();
  await act(async () => {
    source.resolve("recovered");
    await client.retry(query);
  });
  assert.equal(text(), "closed");
});

test("profile pause is reactive while local data and status stay readable", async (t) => {
  let saved = true;
  const pause = createProfilePause({
    read: async () => saved,
    write: async (value) => {
      saved = value;
    },
  });
  const adapter = { step: () => new Promise(() => {}) };
  let control;
  let file = "one";
  function Screen() {
    control = useProfilePause();
    const revision = useAttachmentRevision(new Set([file]));
    return [
      control.state,
      useSyncPaused(),
      useSyncStatus((s) => s.pending),
      useMediaStatus((s) => s.pending),
      Boolean(usePendingNotice()),
      revision,
    ].join("/");
  }
  const { render, text } = await mount(t, Screen, { pause, adapter });
  assert.equal(text(), "paused/true/0/0/false/0");
  await act(async () => control.setPaused(false));
  assert.equal(saved, false);
  assert.equal(text(), "running/false/0/0/false/0");
  file = "two";
  await render({ pause, adapter, active: false });
  assert.equal(text(), "running/false/0/0/false/0");
});

test("the latest local action owns its error even if a previous failure arrives last", async (t) => {
  let action;
  function Screen() {
    action = useMutation((task) => task.promise);
    return action.pending ? "saving" : (action.error?.message ?? "ready");
  }
  const { text } = await mount(t, Screen);
  const first = Promise.withResolvers();
  const last = Promise.withResolvers();
  let one, two;
  await act(async () => {
    one = action.run(first);
    two = action.run(last);
  });
  assert.equal(text(), "saving");
  await act(async () => {
    last.reject(Error("second"));
    await assert.rejects(two, /second/);
    first.reject(Error("first"));
    await assert.rejects(one, /first/);
  });
  assert.equal(text(), "second");
  await act(async () => {
    await action.run({ promise: Promise.resolve() });
  });
  assert.equal(text(), "ready");
});

test("a route prefetched outside React commits without rendering the fallback", async (t) => {
  const item = { key: "item", load: () => "cached" };
  let visible = false;
  function Detail() {
    return useSyncQuery(item);
  }
  function Screen() {
    return visible ? createElement(Detail) : "list";
  }
  const { client, render, text, fallbacks } = await mount(t, Screen);
  client.prefetch(item);
  await client.read(item);
  visible = true;
  await render();
  assert.equal(text(), "cached");
  assert.equal(fallbacks(), 0);
});

for (const timing of ["during", "after"]) {
  test(`a boundary remounts ${timing} cold recovery without replaying the first failure`, async (t) => {
    const failure = Error("local read failed");
    const query = {
      key: "details",
      dependencies: ["items"],
      load: () => {
        throw failure;
      },
    };
    class Boundary extends Component {
      state = { failed: false };
      static getDerivedStateFromError() {
        return { failed: true };
      }
      render() {
        return this.state.failed ? "unavailable" : this.props.children;
      }
    }
    function Detail() {
      return useSyncQuery(query);
    }
    let attempt = 0;
    function Screen() {
      return createElement(Boundary, { key: attempt }, createElement(Detail));
    }
    const { client, caught, text, render } = await mount(t, Screen);
    assert.equal(text(), "unavailable");
    assert.deepEqual(caught, [failure]);
    // A peer commit starts recovery before the boundary is reset. Until
    // that read finishes Suspense owns the loading state.
    const source = Promise.withResolvers();
    query.load = () => source.promise;
    client.invalidate(["items"]);
    if (timing === "after") {
      source.resolve("back");
      await client.preload(query).ready;
    }
    attempt++;
    await render();
    if (timing === "during") {
      assert.equal(text(), "Reading");
      await act(async () => source.resolve("back"));
    }
    assert.equal(text(), "back");
    assert.deepEqual(caught, [failure]);
  });
}
