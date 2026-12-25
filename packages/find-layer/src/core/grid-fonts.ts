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

// With `appText`, the steps past this many cells push single cells on from their column.
export const MAX_PUSHED_CELLS = 18
export const PUSHES = "\x93\x94\x95\x96\x97\x98\x99\x9a\x9b\x9c\x9d\x9e"

export const codeOf = (cell: number) =>
  String.fromCharCode(128 + cell + (cell > 4 ? 1 : 0))

type FromBase64 = Uint8ArrayConstructor & {
  fromBase64(text: string): Uint8Array<ArrayBuffer>
}

const added = new WeakMap<Document, FontFace[]>()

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
  for (const face of faces) doc.fonts.add(face)
}

export const stepsOf = (ems: number[]) =>
  ems.map(
    (width, cell) =>
      `"fl0${String.fromCharCode(48 + cell)}" ${Math.floor((width / 250 - 1) * 16384) / 16.384}`,
  )
