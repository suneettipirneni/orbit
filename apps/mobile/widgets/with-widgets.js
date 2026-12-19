const { withXcodeProject } = require("expo/config-plugins");

// Keep the extension outside ios/ so clean prebuilds use the same Swift sources.
module.exports = function withWidgets(config) {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const name = "OrbitWidgets";
    const objects = project.hash.project.objects;
    let targetID = project.findTargetKey(name) ?? project.findTargetKey(`"${name}"`);
    let target = objects.PBXNativeTarget[targetID];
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
      targetID = uuid;
      const product = objects.PBXFileReference[target.productReference];
      delete product.fileEncoding;
      delete product.lastKnownFileType;
      project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", uuid);
      const group = project.addPbxGroup([], name, '".."');
      project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
    }
    // Also update existing projects on a non-clean Expo prebuild. The intent
    // needs target membership in both processes, with a single file reference.
    const groupID =
      project.findPBXGroupKey({ name }) ?? project.findPBXGroupKey({ name: `"${name}"` });
    // Only Orbit renders HTML. WidgetKit receives the visible pixels.
    for (const file of [
      "widgets/card-snapshot.js",
      "node_modules/temml/dist/temml.min.js",
      "node_modules/temml/LICENSE",
    ]) {
      if (project.hasFile(file)) continue;
      const resource = project.addResourceFile(
        file,
        { target: project.getFirstTarget().uuid },
        groupID,
      );
      const reference = objects.PBXFileReference[resource.fileRef];
      delete reference.explicitFileType;
      delete reference.fileEncoding;
      reference.lastKnownFileType = file.endsWith(".js") ? "sourcecode.javascript" : "text";
    }
    for (const file of [
      "modules/orbit-anki/ios/WidgetSnapshot.swift",
      "modules/orbit-anki/ios/HomeReviewSnapshot.swift",
      "modules/orbit-anki/ios/ReviewAttributes.swift",
      "widgets/ReviewLiveActivity.swift",
      "widgets/OrbitWidgets.swift",
      "widgets/StudyViews.swift",
      "widgets/ActiveReviewWidget.swift",
      "widgets/ReviewAction.swift",
    ]) {
      if (project.hasFile(file)) continue;
      const source = project.addSourceFile(file, { target: targetID }, groupID);
      delete objects.PBXFileReference[source.fileRef].explicitFileType;
      if (file === "widgets/ReviewAction.swift") {
        const host = {
          ...source,
          uuid: project.generateUuid(),
          target: project.getFirstTarget().uuid,
        };
        project.addToPbxBuildFileSection(host);
        project.addToPbxSourcesBuildPhase(host);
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
        SWIFT_ACTIVE_COMPILATION_CONDITIONS: '"$(inherited) ORBIT_WIDGET_EXTENSION"',
        TARGETED_DEVICE_FAMILY: '"1,2"',
      });
    }
    return config;
  });
};
