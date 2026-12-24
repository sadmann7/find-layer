import { BLANK, WIDE } from "./fonts"

// U+0085 starts a row, so it can't also be a step.
const pointOf = (cell: number) => 128 + cell + (cell > 4 ? 1 : 0)

export const codeOf = (cell: number) => String.fromCharCode(pointOf(cell))

const bytes = (font: string) =>
  Uint8Array.from(atob(font), (c) => c.charCodeAt(0))

// The weight keeps the browser from making its own bold.
const sized = (scale: number, unicodeRange: string) => ({
  sizeAdjust: scale * 100 + "%",
  unicodeRange,
  weight: "1 1000",
})

const added = new WeakSet<Document>()
let source: Uint8Array<ArrayBuffer>

export function addFonts(doc: Document) {
  if (added.has(doc)) return
  added.add(doc)
  source = bytes(WIDE)
  const blank = bytes(BLANK)
  const { FontFace } = doc.defaultView as Window & typeof globalThis
  doc.fonts.add(new FontFace("fl-blank", blank))
  // 1,250 ems, as 16 glyphs of 50, because Chromium drops a glyph wider than
  // 32,767 device pixels.
  doc.fonts.add(
    new FontFace("fl-wide", source, sized(1250 / 16 / 50, "U+B,U+85")),
  )
  doc.fonts.add(
    new FontFace("fl-wide", blank, sized(1, "U+1F,U+80-84,U+86-9F")),
  )
}

export function stepFaces(
  win: Window & typeof globalThis,
  family: string,
  ems: number[],
): FontFace[] {
  return ems.flatMap((width, cell) =>
    width > 0
      ? new win.FontFace(
          family,
          source,
          sized(width / 4, "U+" + pointOf(cell).toString(16)),
        )
      : [],
  )
}
