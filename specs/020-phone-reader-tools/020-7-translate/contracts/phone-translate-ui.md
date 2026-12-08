# Contract: phone Translate UI, More → Storage models, app-wide toast

**Feature**: 020-7 | **Research**: R6, R9, R12 | **Rules**: spec 019 (one surface, one chrome store, `useBackClose`),
020-1 (Tools catalogue, active tool chip), spec 012 (i18n), parent FR-015 / FR-016 (≥ 44 pt, accessible names)

## 1. Entry points (FR-018d)

| Where | What it does |
|---|---|
| Selection bar (normal reading AND each Mark text tool's bar) | New button "Translate" → `useTranslationStore.openForSelection({ text, lang })` with the selection's language hint (EPUB `lang`, PDF `/Lang`, none for TXT / Markdown) |
| Tools panel → Translate | Core `PHONE_TOOLS`: `tool('translate', 'navigate', ALL, 'mode', true)`; new kind `'mode'` → `isModeTool(id)`. Picking it sets `activeTool = 'translate'` (chip "Translate", ✕). It ends on ✕, on another tool, or on `open-book`, as every active tool does. |
| While `activeTool === 'translate'` | `useReadingSurface` passes the renderers' existing `translateModeActive = true` and `onTranslateDragEnd = openForSelection` (EPUB / PDF / TXT / Markdown, spec 011). A finished selection opens the sheet translated; no selection bar is shown. Finished = unchanged for 250 ms AND the finger lifted (the host's `touch` event, as on the computer's mouse-up): a selection still being dragged out is never translated. |

`setMode` of the shared store mirrors `activeTool === 'translate'`, so the store's mode rules are the computer's.

## 2. `MobileTranslationSheet` (layer `translate`)

- A bottom sheet (`MobileSheet`). Max height 55 % of the viewport; the page under it stays scrollable and selectable.
  `useBackClose` closes it, and closing it calls the store's `close()`, which stops the running translation (FR-018h).
- **Header**: source picker · Swap · target picker (the computer's `LanguageCombobox`, full-width in the sheet).
  `computer-only` targets are listed, disabled, with "Available on the computer only".
- **Body by status**:

| Status | Shows |
|---|---|
| `translating` / `loading-model` | the source text (2 lines, faded) + a progress line (no percentage for the memory load) |
| `done` | the translation (selectable) · Copy · Listen (`toggleSpeak`) |
| `needs-download` | "To translate {pair}, download its language model ({size}). It stays on this phone and can be removed in More → Storage." + "You are on mobile data." when `cellular` + Download / Not now. With `noSpace`: "Not enough free space ({free} free, {size} needed)." and no Download button. Offline: "A download is needed. Connect to the internet to download {pair} ({size})." |
| `waiting` / `downloading` / `paused` | "{pair}: {percent}%" or "Waiting" or "Paused — continues when you are back online / back in the app" + Cancel. The sheet can be closed; the download goes on (FR-018e). |
| `error` | the message + Retry (as on the computer) |

- "Not now" leaves the sheet in `needs-download` and sends nothing anywhere (Acceptance 2).
- The remembered source (FR-018b) works as on the computer: a hand pick or Swap calls `setSourceLanguage`.

## 3. More → Storage (FR-018f / FR-018g)

- `storageSettings` is removed from `MOBILE_UNAVAILABLE`. `PhoneSettingsSectionPage` renders
  `case 'storage': <PhoneStorageSettings />`. The computer's `StorageSettings` is unchanged and not used on the phone.
- `PhoneStorageSettings` shows ONE card, "Translation models":
  - a total line: "{n} models · {size}";
  - one row per model the host lists (`ready`, `waiting`, `downloading`, `paused`, or failed):
    - the name (`modelDisplayName`) and size;
    - the state: "Ready" / "Waiting" / "{percent}%" / "Paused" / "Failed: {reason}";
    - the action: Remove (ready) / Cancel (waiting / downloading / paused) / Retry (failed);
  - empty state: "No language models on this phone. They are downloaded the first time you translate a language
    pair."
- **Remove** opens a confirmation: "Remove {name}? This frees {size}. You can download it again the next time you
  translate this pair." On confirm → `translationModels.remove`. `busy` → "A translation is running with this model.
  Try again in a moment." The list and total refresh from the host answer.
- State: `translationModelsStore` (zustand, phone-only). It mirrors `translationModels.list()` and `onChange`. Its
  reason goes in `specs/008-shared-core-architecture/contracts/phone-ui.md`: the store mirrors host-owned download
  state that the computer does not have.

## 4. App-wide toast (both hosts)

- `hooks/app/appToastStore.ts`: `show(key, params)`. It holds one message; a new one replaces it; it auto-hides after
  4 s.
- `components/chrome/AppToast.tsx` is mounted once in `App.tsx`:
  - `role="status"`, `aria-live="polite"`;
  - on the phone: above the tab bar / reader bars and the ad slot (spec 023 hide-first rules are unaffected: the toast
    is web content, not a native banner); below sheets;
  - on the computer: bottom-centre, above the mini player (spec 018).
- Used by: "{name} is ready" (FR-018f / FR-018i).

## 5. Strings (spec 012)

`catalogue/{en,vi}/reader-phone.ts` → `translate.*` (sheet, prompt, states). `settings.ts` →
`storage.translationModels.*` (phone card). `reader.ts` → `translation.modelReady` (both hosts). Vietnamese follows
the glossary (no "bạn").

## 6. Accessibility

- Every control is ≥ 44 × 44 pt and named.
- The progress text is in an `aria-live="polite"` region, throttled to whole-percent changes.
- The Translate chip announces "Translate mode on" / "off".
