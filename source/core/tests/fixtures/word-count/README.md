# Word count reference passages (020-5, SC-502, research R3)

One public-domain passage of at least 1 000 words per language (`<lang>.txt`, UTF-8, one paragraph per line) and its
hand split (`<lang>.words.txt`, one word per line, in reading order). SC-502: the shared word rule's count of
`<lang>.txt` must differ from the line count of `<lang>.words.txt` by at most 5 %.

The hand split was made by a person (boundaries marked by hand), following the conventions below, which were written
before any passage was split. The word splitter of the app was never run to make it. A small script only turned the
hand-marked text into one word per line and checked that the words, read in order, use exactly the letters and digits
of the passage (nothing added, dropped or changed).

## Sources and licences

| File | Text | Source | Licence |
|---|---|---|---|
| `en.txt` | Lewis Carroll, *Alice's Adventures in Wonderland* (1866 edition), Chapter I, from "Alice was beginning…" to the end of the paragraph that ends "…hanging from the roof." | [English Wikisource](https://en.wikisource.org/wiki/Alice%27s_Adventures_in_Wonderland_(1866)/Chapter_1), revision 6036302 | Public domain (published 1865 / 1866; the author died in 1898) |
| `vi.txt` | Hồ Biểu Chánh, *Cha con nghĩa nặng* (1929), Chương I, from the start to "- Má, đi đâu, cha há?" | [Vietnamese Wikisource](https://vi.wikisource.org/wiki/Cha_con_ngh%C4%A9a_n%E1%BA%B7ng/Ch%C6%B0%C6%A1ng_I), revision 9161 | Public domain (the author died in 1958: Vietnam, life + 50 years; first published 1929: United States, 95 years) |
| `zh.txt` | 魯迅《狂人日記》, *New Youth* (《新青年》) vol. 4 no. 5 (1918), the diary from section 一 to the end of the paragraph that ends "…滿裝着吃人的意思。" (the classical-Chinese preface is left out) | [Chinese Wikisource, 狂人日記 (1918年本)](https://zh.wikisource.org/wiki/%E7%8B%82%E4%BA%BA%E6%97%A5%E8%A8%98_(1918%E5%B9%B4%E6%9C%AC)), revision 2570802 | Public domain (published 1918; the author died in 1936) |
| `ja.txt` | 芥川龍之介「羅生門」(1915), modern orthography (新字新仮名), from the start to "…どうせただの者ではない。" | [Aozora Bunko](https://www.aozora.gr.jp/cards/000879/card127.html), file `127_15260.html` (底本: ちくま文庫『芥川龍之介全集1』, 1986) | Public domain (published 1915; the author died in 1927); Aozora Bunko text, free to use |
| `th.txt` | พระราชบัญญัติลิขสิทธิ์ พ.ศ. ๒๕๓๗ (Thai Copyright Act B.E. 2537), Royal Gazette vol. 111 part 59 ก, 21 December 1994, from the promulgation ("พระบาทสมเด็จ…") to the definition of "การโฆษณา" in section 4 | [Thai Wikisource](https://th.wikisource.org/wiki/%E0%B8%9E%E0%B8%A3%E0%B8%B0%E0%B8%A3%E0%B8%B2%E0%B8%8A%E0%B8%9A%E0%B8%B1%E0%B8%8D%E0%B8%8D%E0%B8%B1%E0%B8%95%E0%B8%B4%E0%B8%A5%E0%B8%B4%E0%B8%82%E0%B8%AA%E0%B8%B4%E0%B8%97%E0%B8%98%E0%B8%B4%E0%B9%8C_%E0%B8%9E.%E0%B8%A8._2537), revision 231428 | Not subject to copyright: legislation, section 7 (2) of the Act itself; a foreign statute is not protected in the United States either |

Changes made to the source text, nothing else: Wikisource headers, notes, page numbers and zero-width spaces
(U+200B) removed; Aozora furigana (ruby) removed; in `th.txt` the section numbers that the page layout ran into the
text ("มาตรา๑พระราชบัญญัติ…") are separated by spaces as printed in the Gazette ("มาตรา ๑ พระราชบัญญัติ…").

## Hand-split conventions (written before splitting)

All languages:

- one word per line, in reading order; nothing else on the line;
- punctuation, symbols and emoji are not words and are left out (quotes, brackets, dashes, "…", "ฯ" when it stands
  alone as an abbreviation mark is kept on its word: "โปรดเกล้าฯ" is one word);
- a number is one word, whatever its digits ("2026", "3,5", Thai "๒๕๓๗", a bracketed item number "(๑)" → "๑");
- a hyphenated or apostrophe form is one word ("rabbit-hole", "it's"); a dash (— or –) between words separates them;
- a URL or e-mail address is one word (none occurs in these passages).

Per language (SC-502):

- `vi` — dictionary words: a compound written as several syllables is one word ("học sinh", "thăm ruộng" is two:
  "thăm" + "ruộng"); a reduplicative (từ láy) is one word ("lơn tơn", "tả tơi"); a proper name is one word whatever
  its syllables ("Trần Văn Sửu", "Giồng Ké", "Vũng Liêm"); a title with a name ("bà Hương quản Tồn") splits the
  title words from the name; an idiom is split into its words.
- `en` — the FR-006f rules above; words are split at spaces and at dashes.
- `zh` — words as in a standard dictionary (《現代漢語詞典》): a dictionary compound is one word; measure words, the
  aspect particles 了 / 着 / 過, and 的 / 地 / 得 are separate words; a numeral written in characters is one word
  ("三十", "七八"), its measure word separate; a person's or place name is one word.
- `ja` — dictionary words; particles (は / が / を / に / で / と / も / の / へ / から / まで / より / か / や / ばかり …)
  and auxiliaries (いる and ある after て / で, ない, ぬ, れる / られる, せる / させる, ます, たい, だ / です, そうだ,
  らしい, ようだ) are separate words; a verb or adjective with its inflection ending is one word ("待って", "起った",
  "広い", "云う"); a person's or place name is one word ("羅生門", "朱雀大路").
- `th` — dictionary words (พจนานุกรมฉบับราชบัณฑิตยสถาน); a compound noun that is one dictionary headword is one
  word ("พระราชบัญญัติ", "ลิขสิทธิ์", "ราชกิจจานุเบกษา", "สาธารณชน"); other noun phrases are split into their
  dictionary words ("งาน" + "สร้างสรรค์"); a defined term in quotes is split like any other text.

### How the dictionary rule was applied

Where "dictionary word" alone did not settle a case, the split followed these details, the same way throughout the
passage:

- `vi` — a personal pronoun with "ta" is one word ("anh ta", "chị ta"); a classifier before a name or noun is separate
  ("thằng Tý", "con Quyên", "đứa nhỏ"); a coordinate compound is one word ("vợ chồng", "quần áo", "cha con"); a fish
  name with "cá" is one word ("cá lóc"), a tree name after "cây" is not ("cây" + "chùm ruột").
- `zh` — a title after a name is separate ("古久" + "先生"); a four-character idiom (成語) is one word ("交頭接耳",
  "一模一樣"); a potential complement form is one word ("睡不着", "猜不出"); a directional complement is separate
  ("看" + "出", "拖" + "回"), except "起來"; a locative is separate ("嘴" + "裏") unless the pair is a dictionary word
  ("路上", "家裏", "心裏", "那裏", "裏面"); "吃人" is verb + object ("吃" + "人").
- `ja` — the て / で form, the た form, the たり form and the volitional form belong to the verb ("待って", "起った",
  "ついたり", "しよう"); the conditional ば and the も of ても are particles ("いれ" + "ば", "やんで" + "も"); a counter is
  separate from its numeral ("二三" + "人", "一" + "匹"), except dictionary words ("一人", "一番", "一晩"); a
  な-adjective is separate from に ("かすか" + "に"), an adverb in に is one word ("次第に", "すぐに"); a word in Latin
  letters is one word ("Sentimentalisme").
- `th` — the nominalisers การ / ความ are separate words ("การ" + "แสดง"); ผู้ before a verb is separate ("ผู้" + "ทำ")
  unless the pair is a dictionary word ("ผู้เดียว"); นัก- agent nouns are one word ("นักแสดง", "นักร้อง"); ๆ stays with
  the word it repeats ("ใด ๆ"); an abbreviation is one word ("พ.ศ."); a royal title is separate from the royal name.

### Counts

| Language | Words in the hand split |
|---|---|
| `en` | 1 080 |
| `vi` | 1 320 |
| `zh` | 1 331 |
| `ja` | 1 138 |
| `th` | 1 137 |

## Vietnamese compound list (R3)

**Chosen (owner decision, 2026-12-04): the Vietnamese entries of English Wiktionary, CC BY-SA 4.0.**

- Source: the Wiktextract extract of English Wiktionary, Vietnamese entries —
  <https://kaikki.org/dictionary/Vietnamese/kaikki.org-dictionary-Vietnamese.jsonl> (file of 2026-10-30, 52 167
  entries). Original text: <https://en.wiktionary.org/> (Wiktionary contributors).
- Licence: Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0; Wiktionary text is also under GFDL). The
  compound list made from it is an adaptation and is distributed under CC BY-SA 4.0 too, as a separate data file
  (`text/words/data/vi-compounds.ts`); the share-alike terms apply to that file only. Attribution:
  `THIRD_PARTY_NOTICES.md` at the repository root.
- Entry count: **20 762** distinct lowercase words of 2 – 4 Vietnamese syllables (17 981 of 2, 1 659 of 3, 1 122 of 4),
  proper names / characters / romanisations / affixes left out. 26 of 30 compounds sampled from `vi.words.txt` are in
  it. Some entries use the older tone-mark placement ("thuỷ tinh"); the list must be matched after one tone-placement
  normalisation.

Lists checked and rejected (no permissive licence, 2026-12-04):

- Viet11K / 22K / 39K / 74K (Hồ Ngọc Đức, also `duyet/vietnamese-wordlist`, the R3 first candidate): GNU GPL.
- `open-dict-data/ipa-dict` `vi_*.txt` (repository MIT): generated from Hồ Ngọc Đức's GPL word list.
- `vntk/dictionary` (repository MIT): ships the same GPL Viet*K files.
- `minhqnd/dictionary`: data CC BY-SA 4.0, built partly from the GPL list.
- Wikidata lexemes (CC0): 91 Vietnamese lexemes, 25 of them multi-syllable — too few.

## Thai word list and measured accuracy (research R2 update)

**Chosen (owner decision, 2026-12-04): the Thai entries of English Wiktionary, CC BY-SA 4.0** — plain ICU segments
gave +14.1 % on `th.txt`.

- Source: <https://kaikki.org/dictionary/Thai/kaikki.org-dictionary-Thai.jsonl> (file of 2026-10-30). Same licence
  and terms as the Vietnamese list (`text/words/data/th-words.ts`, attribution in `THIRD_PARTY_NOTICES.md`).
- Entry count: **16 068** Thai headwords of two or more characters (names, characters, romanisations, abbreviations
  and affixes left out). Adjacent ICU segments are joined when the joined text is in the list.

Word rule against the hand split (`reference-passages.test.ts`, Node ICU 76.1):

| Language | Counted | Hand | Difference | ICU alone |
|---|---|---|---|---|
| `vi` | 1 379 | 1 320 | +4.5 % | — |
| `en` | 1 080 | 1 080 | 0.0 % | — |
| `zh` | 1 294 | 1 331 | −2.8 % | −6.8 % |
| `ja` | 1 180 | 1 138 | +3.7 % | +17.2 % |
| `th` | 1 181 | 1 137 | +3.9 % | +14.1 % |
