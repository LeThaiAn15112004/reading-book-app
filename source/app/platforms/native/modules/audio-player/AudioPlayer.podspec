Pod::Spec.new do |s|
  s.name           = 'AudioPlayer'
  s.version        = '1.0.0'
  s.summary        = 'Native audiobook player for Readmate (Android only; the iOS side is a stub)'
  s.description    = 'Native audiobook player for Readmate. iOS answers NOT_AVAILABLE_ON_PLATFORM (spec 022).'
  s.license        = 'UNLICENSED'
  s.author         = 'Readmate'
  s.homepage       = 'https://github.com/LeThaiAn15112004/reading-book-app'
  s.platforms      = { :ios => '18.2' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = 'ios/**/*.swift'
end
