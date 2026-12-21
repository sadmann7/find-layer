// Escape in Chromium selects the match. When its row is hidden again, the
// selection has no text but still spans every hidden row on the way, and
// Chromium walks them all on each frame. Real selections in inputs and shadow
// roots also look collapsed here, but have text.
export function clearGhostSelection(doc: Document) {
  const selection = doc.getSelection()
  if (selection?.type !== "Range" || !selection.rangeCount) return
  if (selection.getRangeAt(0).collapsed && !selection.toString())
    selection.removeAllRanges()
}
