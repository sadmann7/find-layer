// Escape in Chromium selects the match. When its row is hidden again, the
// selection has no text but still spans every hidden row on the way, and
// Chromium walks them all on each frame. Real selections in inputs and shadow
// roots also look collapsed here, so those with text or at a host stay.
export function clearGhostSelection(doc: Document) {
  const selection = doc.getSelection()
  if (selection?.type !== "Range" || !selection.rangeCount) return
  const { collapsed, startContainer, startOffset } = selection.getRangeAt(0)
  if (!collapsed || selection.toString()) return
  const at = startContainer.childNodes[startOffset] as Element | undefined
  if (at?.shadowRoot || (startContainer as Element).shadowRoot) return
  selection.removeAllRanges()
}
