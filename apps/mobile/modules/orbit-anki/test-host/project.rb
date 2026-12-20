# SwiftPM's unhosted test process cannot add Keychain items. Generate a
# separate host from the same engine and tests without pulling in Expo.
require 'xcodeproj'

root = File.expand_path('..', __dir__)
project = Xcodeproj::Project.new(File.join(root, '.build', 'Pairing.xcodeproj'))
host = project.new_target(:application, 'PairingHost', :ios, '18.0')
%w[widgets/card-snapshot.js node_modules/temml/dist/temml.min.js].each do |file|
  host.resources_build_phase.add_file_reference(project.new_file(File.expand_path("../../#{file}", root)))
end
tests = project.new_target(:unit_test_bundle, 'CollectionTests', :ios, '18.0')
tests.add_dependency(host)
fixture = ENV['ORBIT_RECEIPT_FIXTURE']
host.resources_build_phase.add_file_reference(project.new_file(fixture)) if fixture

[host, tests].each do |target|
  target.build_configurations.each do |config|
    settings = config.build_settings
    settings['PRODUCT_BUNDLE_IDENTIFIER'] = "app.orbitflashcards.tests.#{target.name}"
    settings['GENERATE_INFOPLIST_FILE'] = 'YES'
    settings['SWIFT_VERSION'] = '6.0'
    settings['SWIFT_INCLUDE_PATHS'] = [File.join(root, 'COrbit')]
    settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = fixture ? 'SWIFT_PACKAGE' : 'DEBUG SWIFT_PACKAGE'
    settings['SUPPORTED_PLATFORMS'] = fixture ? 'iphoneos' : 'iphonesimulator'
    settings['TARGETED_DEVICE_FAMILY'] = '1,2'
    if target == host
      settings['PRODUCT_MODULE_NAME'] = 'OrbitAnki'
      settings['ENABLE_TESTABILITY'] = 'YES'
      settings['OTHER_LDFLAGS'] = %w[-liconv -lc++ -lz -framework Security -framework SystemConfiguration]
      settings['INFOPLIST_KEY_UILaunchScreen_Generation'] = 'YES'
      settings['INFOPLIST_KEY_UIApplicationSceneManifest_Generation'] = 'YES'
    else
      settings['TEST_HOST'] = '$(BUILT_PRODUCTS_DIR)/PairingHost.app/PairingHost'
      settings['BUNDLE_LOADER'] = '$(TEST_HOST)'
    end
  end
end

# The pairing host links the collection engine without Expo, like Package.swift.
sources = Dir[File.join(root, 'ios', '*.swift')].reject do |path|
  path.end_with?('OrbitAnkiModule.swift', 'CardSearchView.swift', 'ReviewKeysView.swift')
end
sources << File.join(__dir__, 'Host.swift')
host.add_file_references(sources.map { |path| project.new_file(path) })
tests.add_file_references(Dir[File.join(root, 'tests', '*.swift')].map { |path| project.new_file(path) })
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(host, tests, launch_target: true)
scheme.save_as(project.path, host.name)
