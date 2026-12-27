Pod::Spec.new do |s|
  s.name           = 'OrivynNative'
  s.version        = '0.1.0'
  s.summary        = 'Text recognition, PDF pages, document scanning and audio conversion for ORIVYN'
  s.license        = 'Apache-2.0'
  s.author         = 'ORIVYN'
  s.homepage       = 'https://github.com/ashuthoshreddy10/ORIVYN-AI'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '*.swift'
  s.resource_bundles = { 'OrivynNative' => ['hey_orivy.bin'] }
  s.frameworks = 'Speech', 'AVFoundation'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
