# Research: Audiobook ZIP import on the phone

Inputs: spec clarifications (2026-12-10), audit note `mobile-zip-import-audit.md`, Desktop code
(`electron/zip-import/*`, `ipc/zip-import.ipc.ts`), phone code (`native/bridge`, `native/host`, `modules/audio-player`).

## R1 — One central-directory parser for both hosts
- **Decision**: Move the EOCD / ZIP64 / central-directory parsing of `electron/zip-import/zip-reader.ts` into core
  `zip/zip-directory.ts`, reading through `RandomAccessSource` (the port already used by `ranged-zip.ts`). It returns the
  same `ZipEntryRecord[]` and throws the same codes. Desktop keeps its `zlib` extraction and calls the core parser.
- **Rationale**: FR-007 / SC-006 — identical refusals on both hosts from one rule set; core tests cover the malicious fixtures once.
- **Alternatives**: reuse `ranged-zip.ts` (limits and output shape differ: EPUB-oriented, in-memory inflate); a Kotlin
  parser (rules duplicated in a language the core tests cannot reach).

## R2 — Where inspection runs on the phone
- **Decision**: In the WebView bridge (`bridge/zip-import.ts`) with core rules and the UI language; reads come from the
  app's copy of the ZIP through a bounded host request `zip.readRange` (≤ 1 MiB per call, central directory ≤ 16 MiB in total).
- **Rationale**: The host may not import core (OD-1); the classification / ordering / messages are core + i18n.
- **Alternatives**: inspection in the host (would duplicate core); in Kotlin (same).

## R3 — Copy of the picked ZIP (clarification Q2)
- **Decision**: `zip.stageArchive { pickId }` copies the picked URI natively (existing `copyUri` path, chunked fallback) to
  `zip-import/{sessionId}/archive.zip` after a free-space check (ZIP size). Removed on discard, expiry (30 min), import end, and at start-up.
- **Rationale**: Content URIs are not reliably seekable; a private copy cannot change, so `archive_changed` only guards the copy.

## R4 — Inflate, verify and hash natively
- **Decision**: New Expo module `modules/zip-extract` (Kotlin): `extractEntry(archiveRel, localOffset, method, compressedSize,
  size, crc32, destRel, maxBytes)` reads the local header, streams stored / deflated data through `Inflater` in 64 KiB buffers,
  enforces the byte count on the ACTUAL output, checks CRC-32, computes SHA-256 while writing, runs on a background queue,
  honours a cancel token between buffers. Relative paths only; the module resolves them under `filesDir` and refuses anything
  outside the `zip-import/` and `books/` roots. iOS: stub that rejects `NOT_AVAILABLE_ON_PLATFORM`.
- **Rationale**: FR-010 / FR-013 / SC-003 — no audio through JS; Hermes has no zlib; Android SDK has everything needed.
- **Alternatives**: `DecompressionStream` in the WebView (whole tracks over the base64 bridge); a third-party unzip package (whole-archive APIs, no per-entry bounds).

## R5 — Probing playability
- **Decision**: For each audio candidate, extract the first ≤ 4 MiB (whole entry for M4A / M4B, as Desktop) to
  `zip-import/{sessionId}/probe/{entryId}.{ext}` and call a new `AudioPlayer.probeFile(rel)` (Media3 `MetadataRetriever` /
  `MediaExtractor`: container + an audio track whose codec the device decodes; duration when known). Delete the probe file after.
- **Rationale**: FR-008 — container + codec, not the extension; reuses the device's real decoder.
- **Alternatives**: parse tags in JS (`music-metadata` is not in the WebView bundle and does not prove the device decodes it).

## R6 — Chapter storage and playback addressing
- **Decision**: Files at `books/{uuid}/tracks/{position}-{id8}.{ext}` (Desktop `safeTrackFileName` rule, basename only),
  `.partial` marker at `books/{uuid}/.partial`. `books.file_path` = chapter 0's relative path, `file_format` = chapter 0's
  format (routing marker, as Desktop). The native player opens `{bookId, trackFile}`; the bridge reads `file_name` from
  `book_audio_chapters` and the native side re-checks it is a plain basename that exists under `books/{bookId}/tracks/`.
- **Rationale**: no stored value can point outside the book's folder; the player never accepts a path.

## R7 — Track-aware progress and the native checkpoint
- **Decision**: Phone `overlay.saveAudioProgress` applies core `audioProgressPatch` with Desktop's rule (multi-track needs
  its own `trackId`; single-file refuses one). The native `CheckpointWriter` entry gains an optional `trackId`, so a progress
  saved while the WebView is suspended keeps the chapter; `takeCheckpoints` replays it through the same rule.

## R8 — Next / previous chapter from system controls
- **Decision**: The native session advertises next / previous when the bridge says there is a neighbouring chapter
  (`setSessionInfo { trackNav: { hasPrevious, hasNext } }`) and emits `audio` events `{ type: 'trackCommand', command: 'next'|'previous' }`;
  the store's existing previous / next actions run them. End of a chapter is the ordinary `ended` → store auto-advance.
- **Rationale**: the player store already owns track switching (one element per track); the native side stays single-file.
- **Risk**: with the WebView suspended in the background, auto-advance waits for JS. Mitigation measured on device
  (quickstart D-3); if the gap exceeds SC-005, a follow-up gives the native session a queue of the remaining chapter files.

## R9 — Interrupted import (clarification Q1)
- **Decision**: No foreground service. At start-up `zip.sweep` removes `zip-import/*` and every `books/*` folder with a
  `.partial` marker and no `books` row; it returns how many were removed, and the import queue shows one
  "An audiobook import did not finish" notice with "Import again" (opens the ZIP picker; the old copy is gone).

## R10 — Single selected track
- **Decision**: Extract it to `staging/{stagingId}/file` and continue the ordinary phone import job from the hash step
  (`files.hashStaged` → `commitStaged`), so duplicates, cover and metadata follow the single-file rules (FR-019).

## R11 — Cover
- **Decision**: The chosen cover (≤ 10 MiB) is read with `zip.readRange` in the WebView, drawn to the standard PNG size like
  other phone covers and written with `files.writeCover` (≤ 4 MB). Preview uses the same bytes as a data URL (≤ 2 MiB, as Desktop).
  No archive cover → the first chapter's embedded picture via the existing phone audio details reader.

## R12 — Limits and feature switch
- **Decision**: `ZIP_IMPORT_LIMITS` unchanged on the phone (spec deferred item). The bridge wires the real `zipImport`
  group only when `features.audiobookZipImportEnabled` is on and the host reports `zip.available` (Android); otherwise the existing `unavailableGroup`.
