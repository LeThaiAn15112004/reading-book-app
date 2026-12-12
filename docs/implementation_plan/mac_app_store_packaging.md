# Mac App Store (MAS) package: assessment and plan

Status: **partly implemented** (2026-12-12). Decided: bundle id `com.anle.readmate`, option B, transcription hidden on
Mac, arm64 first. §1 describes the state before this work.

Done:
- `electron-builder.mas.cjs`, `electron/mas/` entitlements, `npm run package:mas-dev` / `package:mas`
- security-scoped bookmarks (`files/file-access.ts`): "Add file" and "Locate file" dialogs, `resolveBookFile`
- write path without a sibling file (`commitInPlace` in `pdf-sync/pdf-annotation-export.ts`), folder check skipped in
  `pdf-write-eligibility.ts`; check `npm run spike:mas:files`
- transcription was already hidden where no decoder ships; the Premium page no longer lists it on such a Mac

`package:mas-dev` builds and signs with the development identity, but the app is killed at launch (exit 137): no
provisioning profile. Put it at `source/app/platforms/electron/mas/dev.provisionprofile`. **Nothing in §4 is verified
inside the sandbox yet.**

Open: cloud sources show "Not configured" (§4.2); Markdown images beside the file (§4.1); Start at Login (§4.2);
distribution certificate, installer certificate and `store.provisionprofile` (§3).

## 1. Current state

| Item | Today |
|---|---|
| `electron-builder.json5` `mac` | `target: ["dmg"]` only; no icon, category, entitlements or minimum OS |
| `appId` | placeholder `"YourAppID"` (also `APP_USER_MODEL_ID` in `main.ts`, Windows only) |
| Signing on this Mac | only `Apple Development` identities; no `Apple Distribution`, no installer certificate |
| Tools | Xcode 26.2, Electron 39.8.10, electron-builder 26.18.1 |
| Mac icon | none; the 1024 px master (`platforms/native/assets/images/icon.png`) can be used |
| FFmpeg | `win32-x64` only |
| Purchases | built for MAS (`purchases/mas-purchase-service.ts`, `process.mas`), product ids `readmate.apple.monthly.ios` / `.yearly.ios` |

## 2. Decisions needed

1. **Bundle id.** iOS uses `com.anle.readmate` (`app.json`). The IAP listing says the same products serve iOS and Mac,
   which only works when the Mac platform is added to the same app record with the same bundle id. To be confirmed
   against App Store Connect.
2. **Files under the sandbox** (§4.1): A or B.
3. **Transcription** (§4.3): build a macOS FFmpeg, or hide the feature on Mac.
4. **Architecture:** arm64 only (recommended first; set minimum macOS 12+ and check that upload validation accepts it)
   or universal (includes Intel; native modules `better-sqlite3`, `sharp`, `onnxruntime-node`, `@napi-rs/canvas` for
   both and merged).

## 3. Packaging and signing

### Config

A separate `electron-builder.mas.cjs` that extends `electron-builder.json5` (as `electron-builder.store.cjs` does), so
the Windows `appId` (NSIS upgrade identity) is not changed.

- `appId` = confirmed bundle id; `mac.target` `mas-dev` (local test) and `mas` (upload, `.pkg`)
- `mac.category` `public.app-category.books`; `mac.icon` 1024 px PNG; `mac.minimumSystemVersion`
- `buildVersion` raised on every upload; `extendInfo.ITSAppUsesNonExemptEncryption: false` (confirm: HTTPS only)
- `mas.entitlements`, `mas.entitlementsInherit`, `mas.provisioningProfile`
- npm script `package:mas`; a check like `check:store-config` for the placeholder `appId`

### Entitlements (main app)

| Key | Why |
|---|---|
| `com.apple.security.app-sandbox` | required |
| `com.apple.security.application-groups` = `<TeamID>.<bundleId>` | Electron MAS builds need it |
| `com.apple.security.cs.allow-jit` | V8 |
| `com.apple.security.files.user-selected.read-write` | open / save dialogs, PDF annotation write-back |
| `com.apple.security.files.bookmarks.app-scope` | reopen referenced books after relaunch (option B) |
| `com.apple.security.network.client` | cloud sources, URL import, model downloads, StoreKit |
| `com.apple.security.network.server` | Google OAuth loopback server (drop if Google Drive is not offered) |

Child processes (helpers, FFmpeg): `app-sandbox` + `inherit` only, plus `allow-jit` for the Electron helpers.

### Apple account (done by the developer, not by an agent)

1. App ID `<bundleId>` with In-App Purchase.
2. Certificates: **Apple Distribution** and **Mac Installer Distribution**.
3. Profiles: **Mac App Store** (upload) and **macOS App Development** (for `mas-dev`, this Mac registered as a device).
   Keep the profiles out of git.
4. App Store Connect: macOS platform on the app record, subscriptions attached to the macOS version, privacy answers,
   screenshots (`store-listing/apple/mac/`). Upload the `.pkg` with Transporter.

## 4. Features under the sandbox

### 4.1 User files (blocker)

- **Reopen:** `books.file_path` is an absolute path (`files/sandbox.ts`). A sandboxed app loses access to a picked file
  when it quits, so every referenced book fails after a relaunch.
- **Write beside the file:** `writeFileSafelyStreaming` (`pdf-sync/pdf-annotation-export.ts`) creates a temp file next
  to the target. A user-selected file (open or save dialog) grants that file only, so this is expected to fail with
  `permission_denied` for: PDF two-way sync, PDF attachments, graphic-object edits, "Export PDF with annotations",
  annotation export.
- **Markdown images** (`md/md-asset-files.ts`): files next to the `.md` are not readable.
- **Live PDF sync:** `fs.watch` on the folder fails; `StableFileWatcher` already falls back to its `stat` poll.

| | A. Copy imports into the app container on MAS | B. Keep referenced files with security-scoped bookmarks |
|---|---|---|
| Work | small: import copies like URL / cloud downloads | medium: bookmarks from every dialog, stored per book (migration), `startAccessingSecurityScopedResource` around access, relink |
| PDF annotations reach the user's file | **no** | yes, with a MAS write path |
| Matches Windows / dmg behaviour | no | yes |

**Recommendation: B.** The MAS write path: build the incremental update in the container, append it to the picked file
in place, read back, truncate to the old length on failure (original bytes are never rewritten). Less safe than
temp + rename on a crash mid-append. Exports write the chosen file directly. Markdown images: ask for the folder, or
show them as unavailable in the first release.

### 4.2 Other features

| Feature | Expected | Action |
|---|---|---|
| Mini player, tray, run in background | works | test |
| Start at Login | `app.setLoginItemSettings` in MAS depends on the macOS version; `wasOpenedAtLogin` may not be available, so a login launch might show the window | test on `mas-dev`; hide the switch on MAS if unreliable; stays opt-in |
| Update check | already reports `mac-app-store` / unavailable | check the Settings text |
| Purchases | StoreKit 1 through Electron, needs a signed MAS build | sandbox test: buy, restore, renew, relaunch |
| OAuth (Dropbox / OneDrive custom scheme, Google loopback) | works with `protocols` + network entitlements | test |
| Cloud sources in a packaged Mac build | no client ids are embedded (only the Windows Store build does it) → "Not configured" | embed ids for MAS or hide the section; do not ship dead buttons |
| `setAsDefaultProtocolClient`, single-instance lock | handled by the OS / should work | test |
| Open / reveal / save attachments | works through the system | test |
| Translation models, typewriter fonts, SQLite | inside the container / bundle | test |
| Speech process (`fork` of the app binary) | child inherits the sandbox; signing must cover it | test |
| Data from a dmg install | not visible to the MAS app (separate container) | no migration; state it if a dmg was ever distributed |

### 4.3 Transcription

`features.audiobookTranscriptionEnabled` is `true`, Premium lists transcription and the App Review note mentions it, but
there is no macOS FFmpeg: on Mac it can only fail. That is a likely rejection (guideline 2.1).
Either build `darwin-arm64` FFmpeg (`ffmpeg_packaging.md` "Platforms": same flags without `-static`, `otool -L`, stage,
`extraResources`, signed with the inherit entitlements — signing changes the bytes, so the hash check must be settled
as it was for Windows) or hide it on Mac, including from the Premium page there.

## 5. Order of work

1. `electron-builder.mas.cjs`, entitlements, icon, `package:mas` → a sandboxed `mas-dev` app that launches.
2. File access (§4.1, B), verified on that build.
3. Transcription decision; cloud sources; login item.
4. StoreKit sandbox test, then `mas` `.pkg` and upload.

Done when: the `mas` package is sandboxed (`codesign -d --entitlements - <app>`), passes upload validation, and a
relaunched app reopens a referenced book and writes a PDF highlight into it.

## 6. Risks

- Upload or review can reject Electron builds for private API use; only an upload tells.
- Everything in §4 is unverified until step 1 exists.
- `npm run check` does not cover signing or sandbox behaviour.
