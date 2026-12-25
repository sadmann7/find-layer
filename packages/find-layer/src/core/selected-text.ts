// oxlint-disable-next-line no-control-regex
const SEPARATOR = /\n?[\n\x85]([\x80-\x9f])[\x93-\x9e]*\x1f/g
// oxlint-disable-next-line no-control-regex
const UNFINISHED_SEPARATOR = /[\n\x85][\x80-\x9f]*$/

export const replaceSeparators = (text: string) =>
  text.replace(SEPARATOR, (_, code) =>
    code === "\x80" ? "\n" : code === "\x9f" ? "" : "\t",
  )

const plainStartOf = (text: string) =>
  replaceSeparators(text.replace(UNFINISHED_SEPARATOR, "")).slice(1)

export function partOf(block: Element, range: AbstractRange): Range {
  const part = block.ownerDocument.createRange()
  part.selectNodeContents(block)
  if (block.contains(range.startContainer))
    part.setStart(range.startContainer, range.startOffset)
  if (block.contains(range.endContainer))
    part.setEnd(range.endContainer, range.endOffset)
  return part
}

export function textIn(block: Element, range: AbstractRange): string {
  const part = partOf(block, range)
  if (!block.classList.contains("fl-grid")) return part.toString()
  const before = part.cloneRange()
  before.setStart(block, 0)
  before.setEnd(part.startContainer, part.startOffset)
  part.setStart(block, 0)
  return plainStartOf(part.toString()).slice(
    plainStartOf(before.toString()).length,
  )
}
