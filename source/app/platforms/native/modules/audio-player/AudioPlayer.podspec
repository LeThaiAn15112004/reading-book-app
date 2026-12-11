Pod::Spec.new do |s|
  s.name           = 'AudioPlayer'
  s.version        = '1.0.0'
  s.summary        = 'Native audiobook player and Read Aloud for Readmate'
  s.description    = 'Native audiobook player and Read Aloud (Android Media3, iOS AVFoundation).'
  s.license        = 'UNLICENSED'
  s.author         = 'Readmate'
  s.homepage       = 'https://github.com/LeThaiAn15112004/reading-book-app'
  s.platforms      = { :ios => '18.2' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'MediaPlayer'

  s.source_files = 'ios/*.swift'
end
