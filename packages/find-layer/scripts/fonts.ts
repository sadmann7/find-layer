// Writes src/core/fonts.ts: two fonts with empty glyphs. Run it with `node scripts/fonts.ts`.
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { packageDir } from "./package.ts"

const u16 = (...v: number[]) => v.flatMap((n) => [(n >> 8) & 255, n & 255])
const u32 = (...v: number[]) => v.flatMap((n) => u16(n >>> 16, n))
const tag = (s: string) => Array.from(s, (c) => c.charCodeAt(0))
const fill = (n: number, value: number) => Array<number>(n).fill(value)

const RUN = 16
const PARTS = 16
const EM = 1000

// Glyph 1 is as wide as `advances[1]`, and so on. `map` holds the first and last
// character of a range and its glyph. Each lookup runs in order on all text.
function font(advances: number[], map: number[], lookups: number[][]) {
  const n = advances.length
  const cmap = u32(...map)
  let offset = 2 + lookups.length * 2
  const list = [...u16(lookups.length)]
  for (const lookup of lookups) {
    list.push(...u16(offset))
    offset += lookup.length
  }
  const tables: Record<string, number[]> = {
    GSUB: [
      ...u16(1, 0, 10, 30, 42 + lookups.length * 2, 1),
      ...tag("DFLT"),
      ...u16(8, 4, 0, 0, 65535, 1, 0, 1),
      ...tag("ccmp"),
      ...u16(8, 0, lookups.length, ...lookups.keys()),
      ...list,
      ...lookups.flat(),
    ],
    "OS/2": [
      ...u16(4, 0, 400, 5, ...fill(12, 0)),
      ...fill(26, 0),
      ...tag("flay"),
      ...u16(64, 0, 65535, ...fill(5, 0)),
      ...u32(0, 0),
      ...u16(...fill(5, 0)),
    ],
    cmap: [
      ...u16(0, 1, 3, 10),
      ...u32(12),
      ...u16(13, 0),
      ...u32(16 + cmap.length, 0, map.length / 3),
      ...cmap,
    ],
    glyf: fill(4, 0),
    head: [
      ...u32(65536, 0, 0, 0x5f0f3cf5),
      ...u16(0, EM),
      ...u32(0, 0, 0, 0),
      ...u16(0, 0, 0, 0, 0, 8, 2, 0, 0),
    ],
    hhea: [
      ...u32(65536),
      ...u16(800, -200, 0, Math.max(...advances), 0, 0, 0, 1),
      ...u16(...fill(7, 0), n),
    ],
    hmtx: u16(...advances.flatMap((advance) => [advance, 0])),
    loca: u16(...fill(n + 1, 0)),
    maxp: [...u32(65536), ...u16(n, 0, 0, 0, 0, 1, ...fill(8, 0))],
    name: u16(0, 0, 6),
    post: u32(0x30000, ...fill(7, 0)),
  }
  const names = Object.keys(tables).toSorted()
  const start = 12 + 16 * names.length
  const directory = [
    ...u32(65536),
    ...u16(names.length, 128, 3, names.length * 16 - 128),
  ]
  const body: number[] = []
  for (const name of names) {
    const table = tables[name]
    directory.push(...tag(name), ...u32(0, start + body.length, table.length))
    // Tables start on whole groups of base64, so gzip sees the ones both share.
    body.push(...table, ...fill(11 - ((table.length + 11) % 12), 0))
  }
  return Buffer.from([...directory, ...body]).toString("base64")
}

// Turns a run of empty glyphs into one.
const ligature = [4, 1, RUN, ...fill(RUN - 1, 1)]
const join = u16(4, 0, 1, 8, 1, 8, 1, 14, 1, 1, 1, 1, ...ligature)
// Turns glyph 1 into 16 of glyph 2.
const spread = u16(2, 0, 1, 8, 1, 8, 1, 14, 1, 1, 1, PARTS, ...fill(PARTS, 2))

// Chromium lists every character on first use, which takes 40 ms for all of Unicode.
// The first of every ten steps has a width, so a hidden block's text goes on
// several lines. Chromium goes over a whole line to measure one match.
const blank = font(
  [0, 0, EM],
  [
    [0, 0x7f, 1],
    [0x80, 0x80, 2],
    [0x81, 0x8a, 1],
    [0x8b, 0x8b, 2],
    [0x8c, 0x94, 1],
    [0x95, 0x95, 2],
    [0x96, 0xd7ff, 1],
    [0xe000, 0x1ffff, 1],
  ].flat(),
  [join],
)
// Glyph 2 is 50 ems, and glyph 3, a step, is 4. Font sizes are rounded to a 64th
// of a pixel, which a wider step would magnify.
const wide = font(
  [0, 0, 50 * EM, 4 * EM],
  [0x1f, 0x1f, 1, 0x80, 0x9f, 3],
  [spread],
)

writeFileSync(
  resolve(packageDir, "src/core/fonts.ts"),
  `// Made by scripts/fonts.ts.
export const BLANK =
  "${blank}"
export const WIDE =
  "${wide}"
`,
)
