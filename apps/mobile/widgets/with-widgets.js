const { withXcodeProject } = require("expo/config-plugins");

// Keep the extension outside ios/ so clean prebuilds use the same Swift sources.
module.exports = function withWidgets(config) {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const name = "OrbitWidgets";
    const objects = project.hash.project.objects;
    const existing = project.findTargetKey(name) ?? project.findTargetKey(`"${name}"`);
    let target = objects.PBXNativeTarget[existing];
    if (!target) {
      // xcode only adds the host dependency when both sections exist.
      objects.PBXContainerItemProxy ??= {};
      objects.PBXTargetDependency ??= {};
      const { uuid, pbxNativeTarget } = project.addTarget(
        name,
        "app_extension",
        name,
        config.ios.bundleIdentifier + ".widgets",
      );
      target = pbxNativeTarget;
      const product = objects.PBXFileReference[target.productReference];
      delete product.fileEncoding;
      delete product.lastKnownFileType;
      project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", uuid);
      const group = project.addPbxGroup([], name, '".."');
      project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
      for (const file of [
        "modules/orbit-anki/ios/WidgetSnapshot.swift",
        "modules/orbit-anki/ios/ReviewAttributes.swift",
        "widgets/ReviewLiveActivity.swift",
        "widgets/OrbitWidgets.swift",
        "widgets/StudyViews.swift",
      ]) {
        const source = project.addSourceFile(file, { target: uuid }, group.uuid);
        delete objects.PBXFileReference[source.fileRef].explicitFileType;
      }
    }
    const list = objects.XCConfigurationList[target.buildConfigurationList];
    for (const { value } of list.buildConfigurations) {
      Object.assign(objects.XCBuildConfiguration[value].buildSettings, {
        APPLICATION_EXTENSION_API_ONLY: "YES",
        CODE_SIGN_ENTITLEMENTS: '"../widgets/OrbitWidgets.entitlements"',
        CURRENT_PROJECT_VERSION: config.ios.buildNumber ?? "1",
        INFOPLIST_FILE: '"../widgets/Info.plist"',
        IPHONEOS_DEPLOYMENT_TARGET: "18.0",
        MARKETING_VERSION: config.version,
        SWIFT_VERSION: "5.0",
        TARGETED_DEVICE_FAMILY: '"1,2"',
      });
    }
    return config;
  });
};
