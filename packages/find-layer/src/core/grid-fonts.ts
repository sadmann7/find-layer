import {
  FONT,
  MAP,
  OFFSETS,
  PEAK_SIZE,
  PEAKS,
  STEP_MAP,
  STEP_SIZE,
  TAGS,
} from "./fonts"

export const MAX_GRID_CELLS = 30
export const WIDE_EMS = 2500
export const MAX_STEP_EMS = 500

// U+0085 starts a row, so it can't also be a step.
export const codeOf = (cell: number) =>
  String.fromCharCode(128 + cell + (cell > 4 ? 1 : 0))

// Every Chromium that has `column-wrap` has this too.
type FromBase64 = Uint8ArrayConstructor & {
  fromBase64(text: string): Uint8Array<ArrayBuffer>
}

const added = new WeakMap<Document, FontFace[]>()

// Shows the steps in place of empty glyphs, and gives each an axis of its own.
function makeStepFont(font: Uint8Array<ArrayBuffer>) {
  const view = new DataView(font.buffer)
  font[MAP] = STEP_MAP
  for (let i = 0; i < MAX_GRID_CELLS; i++) {
    const peak = PEAKS + i * (STEP_SIZE + 2)
    font[TAGS + i * 20] = 48 + i
    view.setInt16(OFFSETS + i * 2, ((i + 1) * STEP_SIZE) / 2)
    view.setInt16(peak, -0x4000)
    view.setInt16(peak + PEAK_SIZE, 0x4000)
  }
  return font
}

// Any change to a document's fonts restyles all of it, so its lists share these.
export function addFonts(doc: Document) {
  let faces = added.get(doc)
  if (!faces) {
    const { FontFace } = doc.defaultView as Window & typeof globalThis
    const bytes = () => (Uint8Array as FromBase64).fromBase64(FONT)
    faces = [
      new FontFace("fl-blank", bytes()),
      new FontFace("fl-step", makeStepFont(bytes()), {
        unicodeRange: "U+1F,U+80-9F",
        // Keeps the browser from making its own bold.
        weight: "1 1000",
      }),
    ]
    added.set(doc, faces)
  }
  for (const face of faces) if (!doc.fonts.has(face)) doc.fonts.add(face)
}

// A step's axis goes from -1000 to 1000 as its glyph goes from 0 to 500 ems.
// Fonts keep 1/16,384 of that, so it's rounded down here to never go too far.
export const stepsOf = (ems: number[]) =>
  ems.map(
    (width, cell) =>
      `"fl0${String.fromCharCode(48 + cell)}" ${Math.floor((width / 250 - 1) * 16384) / 16.384}`,
  )
