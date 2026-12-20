import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";
import withWidgets from "../widgets/with-widgets.js";

// Run Expo's mod twice, as prebuild does when a generated project is reused.
// Model only the Xcode sections read or written by the widget plugin.
test("prebuild adds one extension and updates both configurations when the app version changes", async () => {
  const sources: string[] = [];
  const debug: Record<string, string> = {},
    release: Record<string, string> = {};
  const targets: Record<string, unknown> = {};
  const files: Record<string, unknown> = { product: {} };
  const project = {
    hash: {
      project: {
        objects: {
          PBXNativeTarget: targets,
          PBXFileReference: files,
          XCConfigurationList: {
            list: { buildConfigurations: [{ value: "debug" }, { value: "release" }] },
          },
          XCBuildConfiguration: {
            debug: { buildSettings: debug },
            release: { buildSettings: release },
          },
        },
      },
    },
    findTargetKey: (name: string) =>
      name === '"OrbitWidgets"' && targets.widget ? "widget" : undefined,
    addTarget(name: string, type: string, _path: string, bundle: string) {
      assert.equal(name, "OrbitWidgets");
      assert.equal(type, "app_extension");
      assert.equal(bundle, "example.orbit.widgets");
      assert.equal(targets.widget, undefined);
      targets.widget = { productReference: "product", buildConfigurationList: "list" };
      return { uuid: "widget", pbxNativeTarget: targets.widget };
    },
    findPBXGroupKey: () => "group",
    hasFile: (file: string) => Object.hasOwn(files, file),
    addResourceFile(file: string) {
      files[file] = {};
      return { fileRef: file };
    },
    getFirstTarget: () => ({ uuid: "app" }),
    generateUuid: () => "action",
    addToPbxBuildFileSection() {},
    addToPbxSourcesBuildPhase(host: { target: string }) {
      assert.equal(host.target, "app");
    },
    addBuildPhase() {},
    addPbxGroup: () => ({ uuid: "group" }),
    addToPbxGroup() {},
    getFirstProject: () => ({ firstProject: { mainGroup: "root" } }),
    addSourceFile(file: string, options: { target: string }) {
      assert.equal(options.target, "widget");
      sources.push(file);
      files[file] = {};
      return { fileRef: file };
    },
  };
  async function prebuild(version: string, buildNumber?: string) {
    const config = withWidgets({
      version,
      ios: { bundleIdentifier: "example.orbit", buildNumber },
    });
    await config.mods.ios.xcodeproj({ ...config, modResults: project, modRequest: {} });
  }
  await prebuild("1.0");
  assert.equal(debug.CURRENT_PROJECT_VERSION, "1");
  await prebuild("1.1", "42");
  assert.deepEqual(debug, release);
  assert.equal(debug.CURRENT_PROJECT_VERSION, "42");
  assert.equal(debug.MARKETING_VERSION, "1.1");
  assert.equal(debug.APPLICATION_EXTENSION_API_ONLY, "YES");
  assert.equal(sources.length, 8);
  assert.equal(new Set(sources).size, sources.length);
  for (const file of sources) await access(new URL("../" + file, import.meta.url));
});
