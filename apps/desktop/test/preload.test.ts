import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire, registerHooks } from "node:module";
import test from "node:test";

// Run the actual preload in this test process. Node isolates test files, so
// the renderer globals never escape into another window or the app.
test("native menus follow the foremost dialog and discard stale review intent", (t) => {
  const messages: unknown[][] = [];
  const send = (...args: unknown[]) => messages.push(args);
  const ipcRenderer = Object.assign(new EventEmitter(), { send, invoke: send });
  const bridge = new Map<string, (...args: unknown[]) => unknown>();
  const contextBridge = {
    exposeInMainWorld: bridge.set.bind(bridge),
    executeInMainWorld: ({ func }: { func: () => void }) => func(),
  };
  const window = Object.assign(new EventTarget(), { close: () => {} });
  let clicks = 0;
  const button = { dataset: { workspaceCommand: "edit" }, click: () => clicks++ };
  const dialog = {
    querySelectorAll: (selector: string) =>
      selector.startsWith("button") ? [button] : [{ dataset: { workspaceEvents: "save save" } }],
  };
  let open = false;
  const document = Object.assign(new EventTarget(), {
    querySelectorAll: (selector: string) => (selector.startsWith("[role") && open ? [dialog] : []),
  });
  let update: () => void;
  class MutationObserver {
    constructor(callback: (changes: { type: string }[]) => void) {
      update = () => callback([{ type: "attributes" }]);
    }
    observe() {}
  }
  Object.assign(globalThis, {
    window,
    document,
    MutationObserver,
    preloadElectron: { ipcRenderer, contextBridge },
  });
  Object.assign(process, { isMainFrame: true });
  process.argv.push("--orbit-local-cloze");
  const hooks = registerHooks({
    resolve(id, context, next) {
      return id === "electron" ? { url: "mock:electron", shortCircuit: true } : next(id, context);
    },
    load(url, context, next) {
      return url === "mock:electron"
        ? {
            format: "commonjs",
            source: "module.exports=globalThis.preloadElectron",
            shortCircuit: true,
          }
        : next(url, context);
    },
  });
  t.after(() => hooks.deregister());
  const require = createRequire(import.meta.url);
  require("../src/workspace-preload.cjs");
  window.dispatchEvent(new Event("DOMContentLoaded"));
  assert.deepEqual(messages.pop(), ["orbit:available", []]);
  open = true;
  update!();
  update!();
  assert.deepEqual(messages.splice(0), [["orbit:available", ["edit", "save"]]]);
  let command;
  window.addEventListener(
    "orbit:workspace-command",
    (event) => (command = (event as CustomEvent).detail),
  );
  ipcRenderer.emit("orbit:command", {}, "save");
  assert.equal(command, "save");
  ipcRenderer.emit("orbit:command", {}, "edit");
  open = false;
  ipcRenderer.emit("orbit:command", {}, "edit");
  assert.equal(clicks, 1);
  ipcRenderer.emit("orbit:preview-open", {}, true);
  assert.equal(bridge.get("orbitPreviewOpen")?.(), true);
  window.close();
  assert.deepEqual(messages.pop(), ["orbit:close-workspace"]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(document, { closest: () => ({ matches: () => true }) });
  document.dispatchEvent(new Event("pointerover"));
  window.dispatchEvent(new Event("orbit:discard-review"));
  t.mock.timers.tick(100);
  assert.deepEqual(messages.splice(0), [["orbit:discard-review"]]);
  document.dispatchEvent(new Event("focusin"));
  t.mock.timers.tick(100);
  assert.deepEqual(messages.pop(), ["orbit:prepare-review"]);
  document.dispatchEvent(new Event("pointerdown"));
  assert.deepEqual(messages.pop(), ["orbit:prepare-review"]);
  let url;
  Object.assign(globalThis, {
    history: { replaceState: (_s: unknown, _t: string, path: string) => (url = path) },
  });
  require("../src/study-preload.cjs");
  ipcRenderer.emit("orbit:study-start", {}, "A & B");
  ipcRenderer.emit("orbit:study-start", {}, "ignored");
  assert.equal(url, "/study-review?id=A%20%26%20B");
});
