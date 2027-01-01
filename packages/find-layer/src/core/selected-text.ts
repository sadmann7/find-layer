// oxlint-disable no-control-regex
const EMPTY = /\n?[\n\x85]\x9f[\x93-\x9e]*\x1f/g
const TABS = /\n?[\n\x85][\x81-\x9e]+\x1f/g
const LINES = /\n?[\n\x85]\x80[\x93-\x9e]*\x1f/g
// oxlint-enable no-control-regex
// oxlint-disable-next-line no-control-regex
const UNFINISHED_SEPARATOR = /[\n\x85][\x80-\x9f]*$/

// A tab's pattern can take the line break before it, so those come last.
export const replaceSeparators = (text: string) =>
  text.replace(EMPTY, "").replace(TABS, "\t").replace(LINES, "\n")

const plainStartOf = (text: string) =>
  replaceSeparators(text.replace(UNFINISHED_SEPARATOR, "")).slice(1)

export function partOf(block: Node, range: AbstractRange): Range {
  const part = block.ownerDocument!.createRange()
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
