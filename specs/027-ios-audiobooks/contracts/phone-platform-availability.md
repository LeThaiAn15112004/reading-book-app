# Contract: audiobook availability per phone platform

- The bridge, at the host handshake, calls `setPhonePlatformFeatures({ platform, audiobooks, audiobookZipImport })`
  on the `host` adapter (`source/app/platforms/host.native.ts`), with the values of data-model "iPhone feature switch".
  Before the handshake both read `false` on iOS and `true` on Android (no screen is shown before the handshake anyway).
- `isFeatureAvailable('audiobooks')` and the existing `AppFeature` `'audiobookZipImport'` (already read by `components/import/ImportMenu.tsx`) read those values on the Mobile
  host; Desktop (`host.electron.ts`) is unchanged.
- Audiobooks off on this phone: `import` refuses an audio file BEFORE copying it with the code `unsupported_format` and
  the catalogue text `main.messages.import.audiobooksNotOnThisPhone` (en + vi); the `audio.*` bridge group answers
  `NOT_AVAILABLE_ON_PLATFORM`; the Library never lists an audiobook entry point.
- ZIP off on this phone: the Import menu hides "Audiobook ZIP", a `.zip` picked in "Add file" is refused with the same
  kind of message, and the `zipImport` group is `unavailableGroup`.
- Android: identical answers to today for every request (SC-009).
