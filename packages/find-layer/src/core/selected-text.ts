// Uncut blocks have separators of their own between cells and rows. A selection
// can end inside one, which then isn't part of it.
const toPlain = (text: string) =>
  text
    // oxlint-disable-next-line no-control-regex
    .replace(/[\n\x85][\x80-\x9f]?$/, "")
    // oxlint-disable-next-line no-control-regex
    .replace(/[\n\x85]([\x80-\x9f])\x1f/g, (_, code) =>
      code === "\x80" ? "\n" : code === "\x9f" ? "" : "\t",
    )
    .slice(1)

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
  return toPlain(part.toString()).slice(toPlain(before.toString()).length)
}
