# Quickstart: 020-7 — validation guide

**Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Contracts**: [host-translation-models.md](contracts/host-translation-models.md),
[translation-models-adapter.md](contracts/translation-models-adapter.md), [phone-translate-ui.md](contracts/phone-translate-ui.md)

## Prerequisites

- `npm install` at the root.
- **Computer**: a mid-range Windows laptop, the same one for every computer measurement.
- **Phone**: the FR-023 trial phone (the mid-range Android phone of 020-4 / 020-6), and a development build with
  `npm run android`.
- One test EPUB with ≥ 30 pages and one English passage of exactly 500 characters (keep it in the test notes, never in
  the repo).

## Automated checks (every increment)

```text
npm run sdk:test                 # phone-translation, manifest, gate, step-timing tests
npm run mobile:test              # translation-models-service, phone translation bridge, overlay source language
npm run typecheck && npm run lint
npm run check:boundaries && npm run check:platform-adapters && npm run check:build-split
npm run build                    # Desktop
npm run spike:translation:main   # computer: progress after cancel, parked load, remove refused while loading
npm run spike:translation:source # spec 011 check, must stay green
```

Expected: all green. `check:build-split` fails if `translationModels.native` or the phone worker reaches the Desktop
bundle. The manifest test fails if a pair has no entry.

## D0 — The computer before any change (SC-009b, SC-009a on the computer)

1. `READMATE_TIMING=1 npm run dev`. Open the test EPUB.
2. **Baseline**: turn 20 pages, open another book, go Library → Collections → Settings → Library. Then run
   `npm run spike:translation:responsiveness -- --label baseline`.
3. **During a translation**: select the 500-character passage and translate it en → vi. While it runs, do the step 2
   actions. Run `… --label translate`.
4. **During a first model load**: remove `opus-mt-en-vi` in Settings → Storage. Translate again, and during the
   download + load do the step 2 actions. Run `… --label download`. Repeat with NLLB (a pair without an OPUS model,
   e.g. vi → ja).
5. Record the medians / max in § Results.

Pass: each label's median ≤ 120 % of the baseline and no single step stalls for > 0.5 s. A fail in step 3 → the
FR-018h fix is in scope (plan § Computer increment).

## D1 — The computer after the FR-018i change

1. Start a model download (step D0.4). Close the panel at 10 %, keep reading, and open the Library. The download goes on.
   Reopen Translate for the same pair: the progress shows. When it finishes, the toast "{model} is ready" shows on the
   Library.
2. During a download, switch the pair: the first model's files are complete afterwards in
   `{userData}/models/Xenova/<name>/`.
3. During a download, remove another model in Settings → Storage: it is refused (busy) and the download is unaffected.
4. Re-run D0.4: the same pass rule applies.

## T1 — FR-023 trial: the computer's model on the phone (FIRST, before increments B – D)

1. Trial build: `npm run android:trial` (the production WebView UI plus the trial pages — `npm run android` builds the
   UI in production mode, where `/spike/translation` does not exist). Open the page from the computer: `chrome://inspect`
   → the app's WebView → Console → `location.hash = '#/spike/translation'`. Put `opus-mt-en-vi` on the phone with
   "Download en → vi" (the host service without UI) and wait for `ready · 100%`.
2. Airplane mode on. On the dev page, translate the 500-character passage 5 times.
3. Pass: each result appears ≤ 5 s after the request (SC-009; the first one includes the load into memory, so record
   it separately); the app is never closed; the translation equals the computer's for the same passage (spot check).
4. Record:
   - the device and Android version;
   - the per-run times;
   - the peak memory of the WebView process (`adb shell dumpsys meminfo <pkg>`);
   - the pass / fail and the date.

A fail → stop; research R14 (fallback re-plan).

## T2 — FR-018c trial: the multilingual model on the phone

Same as T1 with `nllb-200-distilled-600M`, for vi → ja, with 3 runs. Pass = translated and never closed for lack of
memory (time recorded, not judged). Pass → set `features.phoneMultilingualTranslation = true` in the same commit as
this result. Fail → the flag stays `false`. Check that vi → ja shows "Available on the computer only".

## P1 — The phone feature (device pass, after increments B – D)

1. **Prompt** (Acceptance 2, FR-018): on Wi-Fi, select text → Translate → en → vi. The prompt shows the size
   (≈ 107 MB). Pick "Not now": nothing downloads (check the host log / no `models/.partial`). Pick Download.
2. **Background inside the app** (FR-018e, Acceptance 6): at ~10 %, close the sheet, turn pages, close the book, open
   another one, go to Library / Collections / More. Nothing waits. More → Storage shows the % and Cancel (Acceptance 7).
   At 100 % the toast "English → Vietnamese is ready" shows where you are.
3. **Line**: confirm vi → en while en → vi downloads. Storage shows "Waiting". It starts by itself after the first.
4. **Leave the app**: home button at ~30 % for 1 min. Back: it continues from ~30 %, not from 0. Force-stop the app at
   ~50 %. Open it: it continues from ~50 % without a prompt.
5. **Offline**: airplane mode mid-download → "Paused". Off → it continues by itself.
6. **Mobile data**: Wi-Fi off, cellular on → the prompt says "You are on mobile data." The download is allowed.
7. **No space**: fill the phone (leave < size + 200 MB) → the prompt says so, with no Download button.
8. **Translate** (Acceptance 1, SC-009): airplane mode, select 500 characters → result ≤ 5 s, with the pair shown.
9. **Translate tool** (Acceptance 5): Tools → Translate. Chip on. Select → the sheet translates at once, with no
   selection bar. Another selection replaces it. ✕ → normal reading; the selection bar has Translate.
10. **Remembered source** (Acceptance 3): pick the source by hand (or Swap), close and reopen the book → the same
    source.
11. **Remove** (Acceptance 4, FR-018g): More → Storage → Remove en → vi → the confirmation names the size → the total
    drops by it. Translate en → vi again → the prompt again. During a running translation, Remove → refused.
12. **Every format**: steps 8 – 9 on a PDF, a TXT and a Markdown book.

## M1 — SC-009a / SC-009b on the phone

As D0, on the phone, with `readmate.devTiming` on:
- `baseline`;
- `download` (the largest model the phone offers: NLLB if T2 passed, else the largest OPUS pair);
- `translate` (500 characters, en → vi, model ready);
- `load` (first translation after the model was unloaded).

`spike:translation:responsiveness` applies the same pass rule.

## Results (fill in)

| Check | Device | Date | Result | Notes |
|---|---|---|---|---|
| D0 baseline / translate / download (computer) | | | | |
| D1 (computer) | | | | |
| T1 (FR-023) | | | | |
| T2 (FR-018c) | | | | |
| P1 | | | | |
| M1 (SC-009a / SC-009b phone) | | | | |
