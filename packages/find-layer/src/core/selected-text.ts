export function partOf(block: Node, range: AbstractRange): Range {
  const part = block.ownerDocument!.createRange()
  part.selectNodeContents(block)
  if (block.contains(range.startContainer))
    part.setStart(range.startContainer, range.startOffset)
  if (block.contains(range.endContainer))
    part.setEnd(range.endContainer, range.endOffset)
  return part
}

export const cellsIn = (row: Element) =>
  (row.childElementCount ? Array.from(row.children) : [row]).map(
    (cell) => cell.firstChild as Text,
  )

export const textOf = (cell: Text) => cell.data.replace(/\t$/, "")

/** The selected text of a block, with a tab between cells and a line break between rows. */
export function textIn(block: Element, range: AbstractRange): string {
  const part = partOf(block, range)
  return Array.from(block.children)
    .filter((row) => part.intersectsNode(row))
    .map((row) =>
      cellsIn(row)
        .filter((cell) => part.intersectsNode(cell))
        .map((cell) => partOf(cell, part))
        .join(""),
    )
    .join("\n")
}
