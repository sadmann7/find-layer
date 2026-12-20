// Writes a TrueType font that draws every character as one empty glyph, so hidden
// text needs no fallback fonts, kerning or ligatures. The layer's two separators
// get an empty glyph with no width, for use in front of the app's own font.
// Usage: node bench/limits/blank-font.ts > bench/limits/blank-font.txt
const u16 = (...v: number[]) =>
  Buffer.from(v.flatMap((n) => [(n >> 8) & 255, n & 255]))
const u32 = (...v: number[]) =>
  Buffer.from(
    v.flatMap((n) => [
      (n >>> 24) & 255,
      (n >>> 16) & 255,
      (n >>> 8) & 255,
      n & 255,
    ]),
  )
const EM = 1000
const ADVANCE = 500

// Format 13 maps whole ranges to one glyph. Format 4 covers readers that want a BMP table.
const groups = u32(
  0x0,
  0xa,
  1,
  0xb,
  0xb,
  2,
  0xc,
  0x84,
  1,
  0x85,
  0x85,
  2,
  0x86,
  0xd7ff,
  1,
  0xe000,
  0x10ffff,
  1,
)
const format13 = Buffer.concat([
  u16(13, 0),
  u32(16 + groups.length, 0, groups.length / 12),
  groups,
])
// Blink picks the 3,10 table, so the 3,1 table only has to be valid.
const format4 = u16(
  4,
  32,
  0,
  4,
  4,
  1,
  0,
  0x20,
  0xffff,
  0,
  0x20,
  0xffff,
  (1 - 0x20) & 0xffff,
  1,
  0,
  0,
)
const cmap = Buffer.concat([
  u16(0, 2),
  u16(3, 1),
  u32(20),
  u16(3, 10),
  u32(20 + format4.length),
  format4,
  format13,
])
const head = Buffer.concat([
  u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5),
  u16(3, EM),
  u32(0, 0, 0, 0),
  u16(0, 0, 0, 0, 0, 8, 2, 0, 0),
])
const hhea = Buffer.concat([
  u32(0x00010000),
  u16(800, 0xff38, 0, ADVANCE, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 3),
])
const maxp = Buffer.concat([
  u32(0x00010000),
  u16(3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0),
])
const hmtx = u16(ADVANCE, 0, ADVANCE, 0, 0, 0)
const os2 = Buffer.concat([
  u16(4, ADVANCE, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 250, 0),
  Buffer.alloc(10),
  u32(1, 0, 0, 0),
  Buffer.from("flay"),
  u16(0x40, 0x20, 0xffff, 800, 0xff38, 0, 800, 200),
  u32(1, 0),
  u16(500, 700, 0, 0x20, 1),
])
const text = Buffer.from("flblank", "utf16le").swap16()
const names = [1, 2, 4, 6].map((id) => u16(3, 1, 0x409, id, text.length, 0))
const name = Buffer.concat([
  u16(0, names.length, 6 + 12 * names.length),
  ...names,
  text,
])
const post = u32(0x00030000, 0, 0, 1, 0, 0, 0, 0)
const tables: [string, Buffer][] = [
  ["OS/2", os2],
  ["cmap", cmap],
  ["glyf", Buffer.alloc(4)],
  ["head", head],
  ["hhea", hhea],
  ["hmtx", hmtx],
  ["loca", u16(0, 0, 0, 0)],
  ["maxp", maxp],
  ["name", name],
  ["post", post],
]

const pad = (b: Buffer) =>
  Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])
const sum = (b: Buffer) => {
  let s = 0
  const p = pad(b)
  for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0
  return s
}
const build = () => {
  let offset = 12 + 16 * tables.length
  const dir = [
    u32(0x00010000),
    u16(tables.length, 128, 3, tables.length * 16 - 128),
  ]
  for (const [tag, data] of tables) {
    dir.push(Buffer.from(tag), u32(sum(data), offset, data.length))
    offset += pad(data).length
  }
  return Buffer.concat([...dir, ...tables.map(([, data]) => pad(data))])
}
head.writeUInt32BE((0xb1b0afba - sum(build())) >>> 0, 8)
const font = build()
console.error(font.length, "bytes")
process.stdout.write(font.toString("base64"))
