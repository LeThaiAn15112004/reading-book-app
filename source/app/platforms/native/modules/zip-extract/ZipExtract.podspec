Pod::Spec.new do |s|
  s.name           = 'ZipExtract'
  s.version        = '1.0.0'
  s.summary        = 'Native ZIP entry extractor for the Readmate audiobook ZIP import'
  s.description    = 'Inflates one ZIP entry with size, CRC-32 and SHA-256 checks (spec 026 Android, spec 027 iOS).'
  s.license        = 'UNLICENSED'
  s.author         = 'Readmate'
  s.homepage       = 'https://github.com/LeThaiAn15112004/reading-book-app'
  s.platforms      = { :ios => '18.2' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CryptoKit'
  s.libraries = 'compression'

  s.source_files = 'ios/*.swift'
end
