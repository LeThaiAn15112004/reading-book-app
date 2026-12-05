/**
 * Synthetic audio files for the phone tests (spec 022): real container structures `music-metadata` reads, built in
 * memory — an MP3 with an ID3v2.3 tag (title, artist, album, genre, picture, CHAP / CTOC chapters) followed by MPEG
 * frames, and an M4B whose `moov` (tags + Nero `chpl` chapters) comes AFTER a large `mdat`, as in many real audiobooks.
 * They are not playable audio; the native probe of the fake host decides "plays" independently.
 */

const enc = new TextEncoder()

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const bytes = (...values: number[]) => Uint8Array.from(values)
const u16 = (n: number) => bytes((n >>> 8) & 0xff, n & 0xff)
const u32 = (n: number) => bytes((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff)
const u64 = (n: number) => concat([u32(Math.floor(n / 2 ** 32)), u32(n >>> 0)])
const latin1 = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0xff))
const synchsafe = (n: number) => bytes((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f)

/** A tiny valid 1×1 PNG. */
export const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

// ---- MP3 ----

const id3frame = (id: string, body: Uint8Array) => concat([latin1(id), u32(body.length), bytes(0, 0), body])
/** ID3 text: ISO-8859-1 when it fits, else UTF-16 with a BOM (encoding byte 1), as tag editors write Vietnamese. */
const text = (s: string) => {
  if ([...s].every((c) => c.charCodeAt(0) < 256)) return concat([bytes(0), latin1(s)])
  const utf16 = new Uint8Array(s.length * 2)
  for (let i = 0; i < s.length; i++) {
    utf16[i * 2] = s.charCodeAt(i) & 0xff
    utf16[i * 2 + 1] = s.charCodeAt(i) >> 8
  }
  return concat([bytes(1, 0xff, 0xfe), utf16])
}

export interface Mp3Options {
  title?: string
  artist?: string
  album?: string
  genre?: string
  picture?: Uint8Array
  /** `[id, title, startMs, endMs]` */
  chapters?: [string, string, number, number][]
  /** MPEG frames after the tag (each 417 bytes). */
  frames?: number
}

export function buildMp3(options: Mp3Options = {}): Uint8Array {
  const frames: Uint8Array[] = []
  if (options.title) frames.push(id3frame('TIT2', text(options.title)))
  if (options.artist) frames.push(id3frame('TPE1', text(options.artist)))
  if (options.album) frames.push(id3frame('TALB', text(options.album)))
  if (options.genre) frames.push(id3frame('TCON', text(options.genre)))
  if (options.picture) frames.push(id3frame('APIC', concat([bytes(0), latin1('image/png'), bytes(0, 3, 0), options.picture])))
  const chapters = options.chapters ?? []
  if (chapters.length > 0) {
    frames.push(
      id3frame(
        'CTOC',
        concat([latin1('toc'), bytes(0, 3, chapters.length), ...chapters.map(([id]) => concat([latin1(id), bytes(0)]))]),
      ),
    )
    for (const [id, title, a, b] of chapters) {
      frames.push(id3frame('CHAP', concat([latin1(id), bytes(0), u32(a), u32(b), u32(0xffffffff), u32(0xffffffff), id3frame('TIT2', text(title))])))
    }
  }
  const body = concat(frames)
  const frame = new Uint8Array(417)
  frame[0] = 0xff
  frame[1] = 0xfb
  frame[2] = 0x90
  const audio = new Uint8Array(417 * (options.frames ?? 20))
  for (let i = 0; i < audio.length; i += 417) audio.set(frame, i)
  return concat([latin1('ID3'), bytes(3, 0, 0), synchsafe(body.length), body, audio])
}

// ---- M4B ----

const box = (type: string, ...children: Uint8Array[]) => {
  const body = concat(children)
  return concat([u32(8 + body.length), latin1(type), body])
}
const fullBox = (type: string, version: number, ...children: Uint8Array[]) => box(type, bytes(version, 0, 0, 0), ...children)
const dataAtom = (value: string) => box('data', u32(1), u32(0), enc.encode(value))

export interface M4bOptions {
  title?: string
  artist?: string
  /** `[title, startSeconds]` */
  chapters?: [string, number][]
  /** Bytes of (zero) media data before the `moov`. */
  mediaBytes?: number
  /** Brand of `ftyp`. */
  brand?: string
  /** Sample entry format: `mp4a` (AAC) or e.g. `alac`. */
  sampleFormat?: string
}

export function buildM4b(options: M4bOptions = {}): Uint8Array {
  const timescale = 44_100
  const duration = timescale * 3600
  const brand = options.brand ?? 'M4B '
  const ftyp = box('ftyp', latin1(brand), u32(0), latin1(brand), latin1('isom'))
  const mdat = box('mdat', new Uint8Array(options.mediaBytes ?? 4 * 1024 * 1024))
  const mvhd = fullBox('mvhd', 0, u32(0), u32(0), u32(timescale), u32(duration), u32(0x00010000), u16(0x0100), new Uint8Array(10), new Uint8Array(36), new Uint8Array(24), u32(2))
  const tkhd = fullBox('tkhd', 0, u32(0), u32(0), u32(1), u32(0), u32(duration), new Uint8Array(8), u16(0), u16(0), u16(0x0100), u16(0), new Uint8Array(36), u32(0), u32(0))
  const mdhd = fullBox('mdhd', 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0))
  const hdlr = fullBox('hdlr', 0, u32(0), latin1('soun'), new Uint8Array(12), bytes(0))
  const sampleEntry = box(
    options.sampleFormat ?? 'mp4a',
    new Uint8Array(6),
    u16(1), // data reference index
    u16(0),
    u16(0),
    u32(0), // version, revision, vendor
    u16(2),
    u16(16),
    u16(0),
    u16(0), // channels, sample size, compression id, packet size
    u32(timescale * 65536), // sample rate 16.16
  )
  const stsd = fullBox('stsd', 0, u32(1), sampleEntry)
  const stbl = box('stbl', stsd, fullBox('stts', 0, u32(0)), fullBox('stsc', 0, u32(0)), fullBox('stsz', 0, u32(0), u32(0)), fullBox('stco', 0, u32(0)))
  const minf = box('minf', fullBox('smhd', 0, u32(0)), stbl)
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, minf))
  const ilstItems: Uint8Array[] = []
  if (options.title) ilstItems.push(box('©nam', dataAtom(options.title)))
  if (options.artist) ilstItems.push(box('©ART', dataAtom(options.artist)))
  const meta = fullBox('meta', 0, fullBox('hdlr', 0, u32(0), latin1('mdir'), latin1('appl'), new Uint8Array(8), bytes(0)), box('ilst', ...ilstItems))
  const chapters = options.chapters ?? []
  const chpl = fullBox(
    'chpl',
    1,
    u32(0),
    bytes(chapters.length),
    ...chapters.map(([title, start]) => {
      const t = enc.encode(title)
      return concat([u64(Math.round(start * 10_000_000)), bytes(t.length), t])
    }),
  )
  const udta = box('udta', meta, ...(chapters.length > 0 ? [chpl] : []))
  const moov = box('moov', mvhd, trak, udta)
  return concat([ftyp, mdat, moov])
}
