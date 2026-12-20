import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import test, { after, mock } from "node:test";
import type { BrowserWindowConstructorOptions, Session } from "electron";

const origin = "https://workspace.example";
const askForMediaAccess = mock.fn(async (_kind: string) => true);
const quit = mock.fn();
const windows: TestWindow[] = [];

// Capture the real session handlers without prompting the host OS for access.
class TestWindow extends EventEmitter {
  readonly request = mock.fn<Session["setPermissionRequestHandler"]>();
  readonly check = mock.fn<Session["setPermissionCheckHandler"]>();
  readonly webContents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: mock.fn(),
    ipc: new EventEmitter(),
    mainFrame: {},
    session: { setPermissionRequestHandler: this.request, setPermissionCheckHandler: this.check },
  });
  readonly removeMenu = mock.fn();
  readonly show = mock.fn();
  readonly destroy = mock.fn();
  readonly isDestroyed = () => false;
  readonly options: BrowserWindowConstructorOptions;
  constructor(options: BrowserWindowConstructorOptions) {
    super();
    this.options = options;
    windows.push(this);
  }
  async loadFile(_path: string, _options: unknown) {}
}
Object.assign(globalThis, {
  windowFixture: {
    BrowserWindow: TestWindow,
    nativeTheme: { shouldUseDarkColors: false },
    systemPreferences: { askForMediaAccess },
    app: { quit },
  },
});
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === "electron")
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const {BrowserWindow,nativeTheme,systemPreferences,app}=globalThis.windowFixture;",
      };
    return next(id, context);
  },
});
after(() => hooks.deregister());
const { createWindow, firstContent } = await import("../src/window.ts");
const { showStartupError } = await import("../src/startup-error.ts");

test("media requests require one device and a trusted top-level page", async () => {
  createWindow("Workspace", 800, 600, origin, "workspace", true);
  const window = windows.at(-1)!;
  assert.deepEqual(window.options.webPreferences?.additionalArguments, ["--orbit-local-cloze"]);
  const request = window.request.mock.calls[0]!.arguments[0]!;
  const check = window.check.mock.calls[0]!.arguments[0]!;
  function media(
    mediaTypes: string[],
    url = origin + "/#cards",
    isMainFrame = true,
    requestingUrl = origin,
  ) {
    return new Promise<boolean>((respond) =>
      request({ getURL: () => url } as Electron.WebContents, "media", respond, {
        mediaTypes,
        isMainFrame,
        requestingUrl,
      } as Electron.MediaAccessPermissionRequest),
    );
  }
  assert.equal(await media(["audio", "video"]), false);
  assert.equal(await media(["video"], origin + "/other"), false);
  assert.equal(await media(["audio"], undefined, false), false);
  assert.equal(await media(["audio"], undefined, true, "https://other.example"), false);
  assert.equal(askForMediaAccess.mock.callCount(), 0);
  assert.equal(await media(["video"]), true);
  assert.equal(await media(["audio"]), true);
  if (process.platform === "darwin") {
    assert.deepEqual(
      askForMediaAccess.mock.calls.map((c) => c.arguments[0]),
      ["camera", "microphone"],
    );
    askForMediaAccess.mock.mockImplementationOnce(async () => {
      throw Error("denied");
    });
    assert.equal(await media(["audio"]), false);
  }
  const source = { getURL: () => origin + "/" } as Electron.WebContents;
  const details = { mediaType: "audio" } as Electron.PermissionCheckHandlerHandlerDetails;
  assert.equal(check(source, "media", origin, details), true);
  assert.equal(check(null, "media", origin, details), false);
  assert.equal(check(source, "media", "https://other.example", details), false);
});

test("first content ignores child frames and releases listeners on paint or close", async () => {
  for (const event of ["paint", "close"]) {
    const window = createWindow("Study", 800, 600, origin, "study");
    const { ipc, mainFrame } = window.webContents;
    let ready = false;
    const done = firstContent(window)().then(() => {
      ready = true;
    });
    ipc.emit("orbit:content", { senderFrame: {} });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(ready, false);
    if (event === "close") window.emit("closed");
    else ipc.emit("orbit:content", { senderFrame: mainFrame });
    await done;
    assert.equal(ipc.listenerCount("orbit:content"), 0);
    assert.equal(window.listenerCount("closed"), 0);
  }
});

test("startup failures use a sandboxed error page and destroy it if loading fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const load = t.mock.method(TestWindow.prototype, "loadFile");
  await showStartupError("Startup", Error("Missing profile"));
  const window = windows.at(-1)!;
  assert.equal(window.options.webPreferences?.sandbox, true);
  assert.deepEqual(load.mock.calls[0]!.arguments[1], {
    query: { title: "Startup", message: "Missing profile" },
  });
  assert.equal(window.show.mock.callCount(), 1);
  window.emit("closed");
  assert.equal(quit.mock.callCount(), 1);
  load.mock.mockImplementationOnce(async () => {
    throw Error("missing asset");
  });
  await showStartupError("Startup", "Failure");
  assert.equal(windows.at(-1)!.destroy.mock.callCount(), 1);
  assert.equal(windows.at(-1)!.show.mock.callCount(), 0);
});
