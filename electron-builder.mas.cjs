// Mac App Store package (docs/implementation_plan/mac_app_store_packaging.md). Extends the base config, so it gets the
// same `files` allowlist and `afterPack` check. A separate file because the bundle id below must not reach the Windows
// builds (their `appId` is the NSIS upgrade identity). Build: `npm run package:mas` (upload, .pkg) or
// `npm run package:mas-dev` (local sandbox test).
//
// Signing comes from the keychain; the provisioning profiles are local files, never committed:
//   source/app/platforms/electron/mas/store.provisionprofile (Mac App Store) and dev.provisionprofile (development).
// electron-builder adds `com.apple.security.application-groups` from the signing team by itself.
const fs = require('node:fs')

const MAS_DIR = 'source/app/platforms/electron/mas'
const profile = (name) => (fs.existsSync(`${__dirname}/${MAS_DIR}/${name}`) ? { provisioningProfile: `${MAS_DIR}/${name}` } : {})

const signing = {
  entitlements: `${MAS_DIR}/entitlements.mas.plist`,
  entitlementsInherit: `${MAS_DIR}/entitlements.mas.inherit.plist`,
  hardenedRuntime: false,
}

module.exports = {
  extends: './electron-builder.json5',
  appId: 'com.anle.readmate',
  // The Mac App Store version (CFBundleShortVersionString), apart from the Windows builds' version.
  extraMetadata: { version: '1.0.1' },
  // CFBundleVersion, new on every build (UTC YYYYMMDDHHmm) so an upload to App Store Connect never repeats one.
  buildVersion: new Date().toISOString().replace(/\D/g, '').slice(0, 12),
  mac: {
    category: 'public.app-category.books',
    icon: 'source/app/platforms/native/assets/images/icon.png',
    minimumSystemVersion: '12.0',
    extendInfo: { ITSAppUsesNonExemptEncryption: false },
  },
  mas: { ...signing, ...profile('store.provisionprofile'), artifactName: '${productName}-Mac-${version}-AppStore.${ext}' },
  masDev: { ...signing, ...profile('dev.provisionprofile') },
}
