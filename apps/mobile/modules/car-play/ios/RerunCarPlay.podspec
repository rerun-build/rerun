Pod::Spec.new do |s|
  s.name           = 'RerunCarPlay'
  s.version        = '1.0.0'
  s.summary        = 'Draws a call with a coworker on the car screen, through CarPlay.'
  s.description    = 'Draws a call with a coworker on the car screen, through CarPlay.'
  s.author         = 'Rerun'
  s.homepage       = 'https://rerun.build'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # ExpoAppSceneDelegate and ExpoReactNativeFactoryProvider: a car that launches the app starts React Native itself.
  s.dependency 'Expo'
  s.frameworks = 'CarPlay'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
