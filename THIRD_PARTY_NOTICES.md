# Third-party notices

Data and assets from other authors that Readmate ships, with their licences. Fonts used by the PDF typewriter note
are listed in `source/app/platforms/electron/assets/fonts/typewriter/THIRD_PARTY_FONTS.md`; the bundled FFmpeg
licences are in `source/app/platforms/electron/resources/ffmpeg/win32-x64/licenses/`.

## Vietnamese compound word list (Wiktionary)

- **Used in**: `source/core/src/text/words/data/vi-compounds.ts` (the Vietnamese compound list of the word rule,
  spec 020-5, research R3).
- **Source**: the Vietnamese entries of English Wiktionary (<https://en.wiktionary.org/>), by the Wiktionary
  contributors, as extracted by Wiktextract (Tatu Ylonen, "Wiktextract: Wiktionary as Machine-Readable Structured
  Data", LREC 2022) and published at <https://kaikki.org/dictionary/Vietnamese/> (extract of 2026-10-30).
- **Licence**: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0),
  <https://creativecommons.org/licenses/by-sa/4.0/>.
- **Changes**: only the headwords are kept — lowercase words of 2 to 4 Vietnamese syllables, without proper names,
  characters, romanisations and affixes (20 762 entries in that extract), normalised to Unicode NFC. Definitions and
  other content are not used.
- **Licence of the adapted list**: the list file is distributed under CC BY-SA 4.0. This applies to that data file
  only, not to the rest of Readmate.

## Thai word list (Wiktionary)

- **Used in**: `source/core/src/text/words/data/th-words.ts` (the Thai word list of the word rule, spec 020-5,
  research R2 update of 2026-12-04).
- **Source**: the Thai entries of English Wiktionary (<https://en.wiktionary.org/>), by the Wiktionary contributors,
  as extracted by Wiktextract (Tatu Ylonen, "Wiktextract: Wiktionary as Machine-Readable Structured Data", LREC 2022)
  and published at <https://kaikki.org/dictionary/Thai/> (extract of 2026-10-30).
- **Licence**: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0),
  <https://creativecommons.org/licenses/by-sa/4.0/>.
- **Changes**: only the headwords are kept — words of two or more Thai characters, without proper names, characters,
  romanisations, abbreviations and affixes (16 068 entries in that extract), normalised to Unicode NFC. Definitions and
  other content are not used.
- **Licence of the adapted list**: the list file is distributed under CC BY-SA 4.0. This applies to that data file
  only, not to the rest of Readmate.
