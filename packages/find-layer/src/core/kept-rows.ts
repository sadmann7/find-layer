import type { LayerRows } from "./text-layer"

const MAX_GAP = 100

// Edits that make every row again except those around Find's match, as the rows
// to remove and to insert at each index. The row after each edit keeps its text.
// Chromium doesn't say which row holds the match, so it can be any row in view.
export function editsAroundMatch(
  { heldText, latestText, inView }: LayerRows,
  count: number,
  next: number,
  selected: number | undefined,
  pinned = [0, -1],
) {
  const places = new Map<string, number>()
  if (next !== count)
    for (let j = 0; j < next; j++) {
      const text = latestText(j)
      // Repeated text doesn't say which row is which.
      places.set(text, places.has(text) ? -1 : j)
    }
  const ranges =
    selected === undefined
      ? [pinned, inView()].sort((a, b) => a[0] - b[0])
      : [[selected - 10, selected + 10]]
  const edits: number[][] = []
  let from = 0
  let at = 0
  let after = -1
  for (const [first, last] of ranges) {
    const kept: number[][] = []
    for (let i = Math.max(0, first); i <= last && i < count; i++) {
      const j = next === count ? i : places.get(heldText(i))!
      if (j > after) kept.push([i, (after = j)])
    }
    const middle = kept.find(([i]) => i === selected) ?? kept[kept.length >> 1]
    for (const [i, j] of kept) {
      // Rows added between two kept rows land in one block.
      if (Math.abs(j - middle[1]) > MAX_GAP) continue
      edits.push([at, i - from, j - at])
      from = i + 1
      at = j + 1
    }
  }
  if (!at) return
  // Chromium checks every match for each node removed, and faster once the
  // blocks around them are gone.
  return [[from + MAX_GAP, count, 0], ...edits, [at, MAX_GAP, next - at]]
}
