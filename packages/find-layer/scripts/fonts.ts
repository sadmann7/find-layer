// Writes src/core/fonts.ts: a font with empty glyphs. Run it with `node scripts/fonts.ts`.
// A page can load two versions of the package, so a font that changes needs new names.
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { packageDir } from "./package.ts"

const u16 = (...v: number[]) => v.flatMap((n) => [(n >> 8) & 255, n & 255])
const u32 = (...v: number[]) => v.flatMap((n) => u16(n >>> 16, n))
const tag = (s: string) => Array.from(s, (c) => c.charCodeAt(0))
const fill = (n: number, value = 0) => Array<number>(n).fill(value)

const EM = 64
const RUN = 16
const PARTS = 16
const WIDE_EMS = 2500
const STEPS = 30
// Each step glyph goes from 0 to 500 ems with an axis of its own.
const HALF_STEP = 250 * EM

// Glyph 1 has no width. Glyph 2 turns into 16 of glyph 3, 2,500 ems together,
// because Chromium drops a glyph wider than 32,767 device pixels. Then come steps.
const advances = [0, 0, 0, (WIDE_EMS / PARTS) * EM, ...fill(STEPS, HALF_STEP)]
const glyphs = advances.length

// Each group is a first and last character and a glyph, or in format 12 the first
// one's glyph.
const cmapOf = (format: number, groups: number[]) => [
  ...u16(format, 0),
  ...u32(16 + groups.length * 4, 0, groups.length / 3, ...groups),
]
// Chromium lists every character on first use, which takes 40 ms for all of Unicode.
const blankMap = cmapOf(13, [0, 0xd7ff, 1, 0xe000, 0x1ffff, 1])
// U+0085 starts a row, so it can't also be a step.
const stepMap = cmapOf(
  12,
  [0x1f, 0x1f, 2, 0x80, 0x84, 4, 0x85, 0x85, 1, 0x86, 0x9e, 9, 0x9f, 0x9f, 1],
)

// Turns a run of 16 empty glyphs into one, twice over. Longer runs take longer to
// rule out at the end of each line.
const ligature = [4, 1, RUN, ...fill(RUN - 1, 1)]
const join = u16(4, 0, 1, 8, 1, 8, 1, 14, 1, 1, 1, 1, ...ligature)
const spread = u16(2, 0, 1, 8, 1, 8, 1, 14, 1, 1, 2, PARTS, ...fill(PARTS, 3))

// Chromium drops all of a font's axes when it has no `gvar`, and reads advances
// from there. An empty glyph has four points, and the second is its advance.
const deltas = (by: number) => [0, 0x80, 0x40, ...u16(by), 0x81, 0x83, 0]
const axes = [...Array(STEPS).keys()]
const axis = [...tag("fl00"), ...u32(-1000 << 16, 0, 1000 << 16), 0, 0, 1, 0]
const peak = [...u16(8, 0xa000), ...fill(STEPS * 2)]
const step = [
  ...u16(2, 4 + peak.length * 2),
  ...peak,
  ...peak,
  ...deltas(-HALF_STEP),
  ...deltas(HALF_STEP),
]
const stepsAt = 20 + (glyphs + 1) * 2

const tables: Record<string, number[]> = {
  GSUB: [
    ...u16(1, 0, 10, 30, 48, 1),
    ...tag("DFLT"),
    ...u16(8, 4, 0, 0, 65535, 1, 0, 1),
    ...tag("ccmp"),
    ...u16(8, 0, 3, 0, 1, 2),
    ...u16(3, 8, 8 + join.length, 8 + join.length * 2),
    ...join,
    ...join,
    ...spread,
  ],
  "OS/2": fill(96),
  cmap: [...u16(0, 1, 3, 10), ...u32(12), ...blankMap, ...stepMap],
  fvar: [
    ...u16(1, 0, 16, 2, STEPS, 20, 0, 4 + STEPS * 4),
    ...axes.flatMap(() => axis),
  ],
  glyf: fill(4),
  gvar: [
    ...u16(1, 0, STEPS, 0),
    ...u32(stepsAt),
    ...u16(glyphs, 0),
    ...u32(stepsAt),
    ...fill((glyphs + 1) * 2),
    ...axes.flatMap(() => step),
  ],
  head: [
    ...u32(65536, 0, 0, 0x5f0f3cf5),
    ...u16(0, EM),
    ...u32(0, 0, 0, 0),
    ...u16(0, 0, 0, 0, 0, 8, 2, 0, 0),
  ],
  hhea: [
    ...u32(65536),
    ...u16(48, -16, 0, Math.max(...advances), 0, 0, 0, 1),
    ...u16(...fill(7), glyphs),
  ],
  hmtx: u16(...advances.flatMap((advance) => [advance, 0])),
  loca: u16(...fill(glyphs + 1)),
  maxp: [...u32(65536), ...u16(glyphs, 0, 0, 0, 0, 1, ...fill(8))],
  name: u16(0, 0, 6),
  post: u32(0x30000, ...fill(7)),
}
for (const name of (process.env.DROP ?? "").split(",")) delete tables[name]
const names = Object.keys(tables).toSorted()
const at: Record<string, number> = {}
const directory = [
  ...u32(65536),
  ...u16(names.length, 128, 3, names.length * 16 - 128),
]
const body: number[] = []
for (const name of names) {
  at[name] = 12 + 16 * names.length + body.length
  directory.push(...tag(name), ...u32(0, at[name], tables[name].length))
  body.push(...tables[name], ...fill(3 - ((tables[name].length + 3) % 4)))
}
const font = Buffer.from([...directory, ...body]).toString("base64")

writeFileSync(
  resolve(packageDir, "src/core/fonts.ts"),
  `// Made by scripts/fonts.ts. What sets the steps apart is left at 0 for addFonts()
// to fill in at the places below, which is smaller than storing it.
export const FONT =
  "${font}"
export const MAP = ${at.cmap + 11}
export const STEP_MAP = ${12 + blankMap.length}
export const TAGS = ${at.fvar + 19}
export const OFFSETS = ${at.gvar + 20 + (glyphs - STEPS + 1) * 2}
export const PEAKS = ${at.gvar + stepsAt + 8}
export const STEP_SIZE = ${step.length}
export const PEAK_SIZE = ${peak.length}
`,
)
