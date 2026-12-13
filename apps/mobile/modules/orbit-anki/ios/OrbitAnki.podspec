Pod::Spec.new do |s|
  s.name = 'OrbitAnki'
  s.version = '0.1.0'
  s.summary = 'Local Anki collection for Orbit'
  s.description = s.summary
  s.author = 'Orbit'
  s.homepage = 'https://orbit-flashcards.vercel.app'
  s.license = 'AGPL-3.0-or-later'
  s.platforms = { :ios => '18.0' }
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.{h,swift}'
  s.frameworks = 'Security', 'SystemConfiguration'
  s.libraries = 'orbit_anki', 'c++', 'iconv', 'z'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_VERSION' => '5.9' }
  s.script_phase = {
    :name => 'Build Anki for iOS',
    :script => 'bash "$PODS_TARGET_SRCROOT/../../../build-engine.sh"',
    :execution_position => :before_compile
  }
end
