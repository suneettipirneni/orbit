const { withXcodeProject, withFinalizedMod } = require("expo/config-plugins");
const { copyFileSync, mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const name = "OrbitWatch";

// Keep the sources in version control and let Expo regenerate the native project.
module.exports = function withWatch(config) {
  withXcodeProject(config, (config) => {
    const project = config.modResults;
    const objects = project.hash.project.objects;
    const existing = project.findTargetKey(name) ?? project.findTargetKey(`"${name}"`);
    let target = objects.PBXNativeTarget[existing];
    if (!target) {
      objects.PBXContainerItemProxy ??= {};
      objects.PBXTargetDependency ??= {};
      // node-xcode knows how to embed a watch2_app in the phone. Modern
      // single-target SwiftUI apps use the regular application product type.
      const { uuid, pbxNativeTarget } = project.addTarget(name, "watch2_app", name);
      target = pbxNativeTarget;
      target.productType = '"com.apple.product-type.application"';
      const product = objects.PBXFileReference[target.productReference];
      delete product.fileEncoding;
      delete product.lastKnownFileType;
      project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", uuid);
      project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", uuid);
      const group = project.addPbxGroup([], name, '".."');
      project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
      for (const file of [
        "modules/orbit-anki/ios/WatchStudy.swift",
        "modules/orbit-anki/ios/ReviewRemote.swift",
        "watch/RemoteView.swift",
        "watch/NearbyRemote.swift",
        "watch/OrbitWatch.swift",
        "watch/PhoneSession.swift",
        "watch/TodayView.swift",
        "watch/ReviewView.swift",
      ]) {
        const source = project.addSourceFile(file, { target: uuid }, group.uuid);
        delete objects.PBXFileReference[source.fileRef].explicitFileType;
      }
      const asset = project.addResourceFile(
        "ios/WatchAssets.xcassets",
        { target: uuid },
        group.uuid,
      );
      delete objects.PBXFileReference[asset.fileRef].fileEncoding;
      delete objects.PBXFileReference[asset.fileRef].explicitFileType;
    }
    const list = objects.XCConfigurationList[target.buildConfigurationList];
    for (const { value } of list.buildConfigurations) {
      const settings = objects.XCBuildConfiguration[value].buildSettings;
      delete settings.INFOPLIST_FILE;
      Object.assign(settings, {
        ASSETCATALOG_COMPILER_APPICON_NAME: "AppIcon",
        CURRENT_PROJECT_VERSION: config.ios.buildNumber ?? "1",
        GENERATE_INFOPLIST_FILE: "YES",
        INFOPLIST_KEY_CFBundleDisplayName: "Orbit",
        INFOPLIST_KEY_WKCompanionAppBundleIdentifier: config.ios.bundleIdentifier,
        INFOPLIST_KEY_NSBluetoothAlwaysUsageDescription:
          '"Find an iPad running Orbit to control its review buttons."',
        MARKETING_VERSION: config.version,
        PRODUCT_BUNDLE_IDENTIFIER: config.ios.bundleIdentifier + ".watchkitapp",
        SDKROOT: "watchos",
        SUPPORTED_PLATFORMS: '"watchos watchsimulator"',
        SWIFT_VERSION: "5.0",
        TARGETED_DEVICE_FAMILY: "4",
        WATCHOS_DEPLOYMENT_TARGET: "26.0",
      });
    }
    return config;
  });

  return withFinalizedMod(config, [
    "ios",
    (config) => {
      const root = config.modRequest.platformProjectRoot;
      const icon = path.join(root, "WatchAssets.xcassets", "AppIcon.appiconset");
      mkdirSync(icon, { recursive: true });
      // Expo has already flattened the shared 1024px artwork for the App Store.
      const phoneIcon = path.join(root, "Orbit/Images.xcassets/AppIcon.appiconset");
      const { images } = require(path.join(phoneIcon, "Contents.json"));
      copyFileSync(path.join(phoneIcon, images[0].filename), path.join(icon, "Orbit.png"));
      writeFileSync(
        path.join(icon, "Contents.json"),
        JSON.stringify({
          images: [
            { filename: "Orbit.png", idiom: "universal", platform: "watchos", size: "1024x1024" },
          ],
          info: { author: "xcode", version: 1 },
        }),
      );
      return config;
    },
  ]);
};
