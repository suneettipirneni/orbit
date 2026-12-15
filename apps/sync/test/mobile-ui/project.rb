# Keep UI automation outside the Expo project. Nothing is linked into
# Orbit, and rerunning expo prebuild cannot erase or duplicate this test.
# Xcode installs a tiny placeholder as the UI test's default target. The
# test explicitly opens the separately built release app by bundle ID.
require 'xcodeproj'

project = Xcodeproj::Project.new(ARGV.fetch(0))
host = project.new_target(:application, 'Driver', :ios, '18.0')
tests = project.new_target(:ui_test_bundle, 'OrbitUI', :ios, '18.0')
tests.add_dependency(host)
[host, tests].each do |target|
  target.build_configurations.each do |config|
    settings = config.build_settings
    settings['PRODUCT_BUNDLE_IDENTIFIER'] = "app.orbitflashcards.tests.#{target.name}"
    settings['GENERATE_INFOPLIST_FILE'] = 'YES'
    settings['SUPPORTED_PLATFORMS'] = 'iphonesimulator'
    settings['SWIFT_VERSION'] = '5.0'
    if target == host
      settings['INFOPLIST_KEY_UILaunchScreen_Generation'] = 'YES'
      settings['INFOPLIST_KEY_UIApplicationSceneManifest_Generation'] = 'YES'
    else
      settings['TEST_TARGET_NAME'] = host.name
    end
  end
end
shell = File.expand_path('../../../mobile/modules/orbit-anki/test-host/Host.swift', __dir__)
host.add_file_references([project.new_file(shell)])
tests.add_file_references([project.new_file(File.join(__dir__, 'StudyTests.swift'))])
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(host, tests, launch_target: true)
scheme.save_as(project.path, 'OrbitUI')
