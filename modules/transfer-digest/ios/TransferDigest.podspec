Pod::Spec.new do |s|
  s.name           = 'TransferDigest'
  s.version        = '1.0.0'
  s.summary        = 'Streaming SHA-256 for file downloads'
  s.license        = 'MIT'
  s.author         = 'Yu'
  s.homepage       = 'https://github.com/YuOS-Labs/yuos-mobile'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
