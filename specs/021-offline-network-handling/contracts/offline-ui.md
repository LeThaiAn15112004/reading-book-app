# Contract: what the reader sees offline

Every text is in `source/core/src/i18n/catalogue/{en,vi}/network.ts` (FR-012) and follows the three-part pattern of
FR-016: (1) what can't be done now → (2) it needs an internet connection → (3) what will happen / what to do. A label
carries parts 1–2 and shows part 3 when chosen (tooltip / description, `aria-describedby`). No "error" / "failed" /
"lỗi" / "thất bại" appears for a missing connection. "Your books still open as usual" appears only in the queue card and
the cloud panel.

All surfaces read `connectivityStore` (shown state). They change by themselves within 5 s of the connection changing,
with no reload. Marks use text or an icon besides colour (FR-011).

| Surface (file) | Online | Offline |
|---|---|---|
| Import button + dropdown (`components/import/ImportMenu.tsx`, used by `screens/Library/components/layout/LibraryTopBar.tsx` and `LibraryEmptyState.tsx`) | ONE "Import" button on every width; dropdown: Add file, From URL, Audiobook ZIP (flag), Google Drive, Dropbox, OneDrive; a cloud entry opens that provider's Cloud Sources panel | Add file / ZIP unchanged; From URL stays enabled, marked "Needs an internet connection"; each cloud entry visible, disabled, "Needs an internet connection to see your files on <provider>" |
| URL dialog (`components/import/ImportUrlDialog.tsx`) | as today | says the book will be added when back online; Add queues the job |
| Cloud Sources menu provider entries (`components/chrome/AppMenubar.tsx`) | as today | visible, disabled, "Needs an internet connection to see your files on <provider>" |
| Cloud panel (`screens/Library/components/cloud/CloudSourcesHub.tsx`, `logic/useCloudSources.ts`) | as today; choosing a file queues it (no per-row toast) | linked accounts stay linked + "You're offline — files can't be listed"; Link / Sync now disabled with the reason; a list already on screen stays with "You're offline — this list may be out of date", and its rows can still be queued; reassurance line |
| Import queue card / pill / placeholders (`ImportQueueCard.tsx`, `ImportQueueList.tsx`, `importQueueText.ts`, `ImportPlaceholder*.tsx`) | as spec 016 | network jobs show "Waiting for connection" + Cancel; card shows the reassurance line; `connection_dropped` → "couldn't be added because the connection kept dropping" + Try again + Remove |
| Translation popover (`screens/Reader/components/translation/TranslationPopover.tsx`) | as today | pair not on device: "The <pair> translation needs a one-time download — it needs an internet connection — Try again once you're back online"; Try again disabled until online, then enabled by itself; a downloaded pair translates with no message |
| Translation download stopped (`NETWORK_UNAVAILABLE`) | — | "The <pair> download stopped — the connection was lost — Try again"; Try again follows the same online rule |
| Transcribe dialog / Settings → Storage speech models (`screens/AudioBook/components/TranscribeDialog.tsx`, `logic/transcriptStore.ts`) | as today | Download disabled + three-part text; a stopped download offers Try again (online only) |
| Opening screen, online-only book (`components/reader/ReaderOpeningScreen.tsx`) | as spec 017 | Try again disabled + "It can be opened once you're back online"; enabled by itself when online; the book opens only on the tap |
| Connection notice (`components/chrome/ConnectivityNotice.tsx`, mounted once in `App.tsx`) | — | only when network import jobs run or wait: "Connection lost — <n> books will be added when you're back online" / "Back online — adding <n> books"; `role="status"`, polite, no focus move, closes after 6 s, close button |

Nothing else shows a network message offline (FR-001). That covers reading, marking, drawing, notes, library,
collections, settings, reminders, read aloud and annotation import / export.

## Accessibility (FR-011)

- Disabled entries keep their place in the tab order with `aria-disabled="true"` plus the reason in
  `aria-describedby`. They are never removed or hidden.
- State changes on a visible surface are announced by its own polite live region. Only the notice announces app-wide
  changes, and only under FR-015.
- On the phone (when FR-014 applies) every control is at least 44 × 44 pt.
