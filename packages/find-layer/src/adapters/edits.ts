import type { TextLayer } from "../core/text-layer"

const MAX_SHIFT = 1000
const MAX_EDITS = 500
const MAX_DIFF = 2000
const MAX_CHECK_EDITS = 50
const MAX_CHECK_SHIFT = 100
const NEW_COUNT_DELAY_MS = 200
const SAME_COUNT_DELAY_MS = 1000
const CHECK_SLICE_MS = 4
const CHECK_PAUSE_MS = 16

export interface RowFollower {
  changedSamples(count: number): number[]
  follow(): boolean
}

export function followRows(layer: TextLayer, onEdit: () => void): RowFollower {
  const { rows, setCount, update, insert, remove, reset, destroy } = layer
  let isTextStable = true
  let checkTimer: ReturnType<typeof setTimeout> | undefined
  let checkDelay = Infinity
  let isChecking = false
  let canCheck = true

  const isSame = (held: number, latest: number) =>
    rows.heldText(held) === rows.latestText(latest)

  function changedSamples(count: number) {
    const kept = Math.min(count, layer.count)
    const picked = new Set<number>()
    if (!kept || !isTextStable) return []
    const [first, last] = rows.inView()
    for (let i = first; i <= last && i < kept; i++) picked.add(i)
    const spread = count === layer.count ? 8 : 32
    for (let k = 1; k <= spread; k++)
      picked.add(Math.ceil((kept * k) / spread) - 1)
    return Array.from(picked).filter((i) => !isSame(i, i))
  }

  function updateOne(next: number) {
    const changed = changedSamples(next)
    const last = Math.min(layer.count, next) - 1
    if (changed.length > 1) return false
    if (changed.length) {
      const isLastOnly =
        next > layer.count &&
        changed[0] === last &&
        (!last || isSame(last - 1, last - 1))
      if (next !== layer.count && !isLastOnly) return false
      update(changed[0])
    }
    setCount(next)
    return true
  }

  function apply(next: number, canShift = true) {
    const { count } = layer
    const kept = Math.min(count, next)
    let start = 0
    while (start < kept && isSame(start, start)) start++
    if (
      canShift &&
      start < kept &&
      shiftRows(start, count - start, next - start)
    ) {
      if (!updateOne(next)) apply(next, false)
      return
    }
    let end = 0
    while (end < kept - start && isSame(count - 1 - end, next - 1 - end)) end++
    const removed = count - start - end
    const added = next - start - end
    const gaps =
      !removed || !added
        ? [[start, removed, added]]
        : Math.max(removed, added) <= MAX_DIFF
          ? alignByText(start, removed, added)
          : editsByIndex(start, removed, added)
    const edits = gaps.reduce((sum, [, a, b]) => sum + Math.min(a, b), 0)
    if (edits > MAX_EDITS) return reset(next)
    for (const [at, removed, added] of gaps) {
      const shared = Math.min(removed, added)
      for (let i = 0; i < shared; i++) update(at + i)
      remove(at + shared, removed - shared)
      insert(at + shared, added - shared)
    }
  }

  function editsByIndex(start: number, removed: number, added: number) {
    const shared = Math.min(removed, added)
    const gaps: number[][] = []
    for (let i = start; i < start + shared && gaps.length <= MAX_EDITS; i++)
      if (!isSame(i, i)) gaps.push([i, 1, 1])
    return [...gaps, [start + shared, removed - shared, added - shared]]
  }

  function alignByText(start: number, removed: number, added: number) {
    const held = Array.from({ length: removed }, (_, i) =>
      rows.heldText(start + i),
    )
    const latest = Array.from({ length: added }, (_, i) =>
      rows.latestText(start + i),
    )
    const places = new Map<string, number>()
    held.forEach((text, i) => places.set(text, places.has(text) ? -1 : i))
    const gaps: number[][] = []
    let from = 0
    let to = 0
    function close(heldEnd: number, latestEnd: number) {
      while (from < heldEnd && to < latestEnd && held[from] === latest[to]) {
        from++
        to++
      }
      if (from < heldEnd || to < latestEnd)
        gaps.push([start + to, heldEnd - from, latestEnd - to])
      from = heldEnd
      to = latestEnd
    }
    latest.forEach((text, k) => {
      const place = places.get(text) ?? -1
      const next = places.get(latest[k + 1]) ?? -1
      const hasMovedAhead = next >= from && next < place
      if (place >= from && !hasMovedAhead) close(place, k)
    })
    close(removed, added)
    return gaps
  }

  function shiftRows(
    start: number,
    removed: number,
    added: number,
    nextChanged = start,
  ) {
    const held = rows.heldText(start)
    const latest = rows.latestText(start)
    const isAligned = (from: number, to: number, n: number) =>
      [1, n >> 1, (n >> 1) + 1, nextChanged - to].every(
        (k) =>
          k >= n || (k < 0 ? nextChanged === start : isSame(from + k, to + k)),
      )
    const maxShift = nextChanged > start ? MAX_CHECK_SHIFT : MAX_SHIFT
    for (let n = 1; n <= maxShift; n++) {
      if (
        n < removed &&
        rows.heldText(start + n) === latest &&
        isAligned(start + n, start, Math.min(removed - n, added))
      ) {
        remove(start, n)
        return true
      }
      if (
        n < added &&
        rows.latestText(start + n) === held &&
        isAligned(start, start + n, Math.min(removed, added - n))
      ) {
        insert(start, n)
        return true
      }
    }
    return false
  }

  function fixRow(index: number) {
    update(index)
    layer.measure()
    if (!isSame(index, index)) canCheck = false
  }

  // The samples can miss a change among rows with the same text, so this compares every row.
  // The next row that differs tells an edit from rows that moved.
  function check(at: number, changed: number, edits: number) {
    isChecking = true
    if (!at) checkDelay = Infinity
    const { count } = layer
    const end = performance.now() + CHECK_SLICE_MS
    try {
      while (at < count) {
        if (isSame(at, at)) at++
        else if (changed < 0) changed = at++
        else {
          // This throws before anything moves if the app has dropped rows but not its count.
          rows.latestText(count - 1)
          if (++edits > MAX_CHECK_EDITS) {
            apply(count, false)
            layer.measure()
            at = count
            changed = -1
          } else if (shiftRows(changed, count - changed, count - changed, at)) {
            setCount(count)
            layer.measure()
            at = changed
            changed = -1
          } else {
            fixRow(changed)
            changed = at++
          }
        }
        if (performance.now() > end) {
          checkTimer = setTimeout(check, CHECK_PAUSE_MS, at, changed, edits)
          return
        }
      }
      if (changed >= 0) fixRow(changed)
    } catch {
      // Following the new count checks again.
    }
    isChecking = false
    const delay = checkDelay
    checkDelay = Infinity
    queueCheck(delay)
  }

  function queueCheck(delay: number) {
    if (!isTextStable || !canCheck || delay >= checkDelay) return
    checkDelay = delay
    if (isChecking) return
    clearTimeout(checkTimer)
    checkTimer = setTimeout(check, delay, 0, -1, 0)
  }

  function follow(next = layer.count) {
    const isNewCount = next !== layer.count
    let hasChanged: boolean
    try {
      hasChanged = changedSamples(next).length > 0
    } catch {
      // Until a virtualizer has the new count, getText can fail for rows that are gone.
      if (isNewCount) setCount(next)
      return false
    }
    if (!hasChanged) setCount(next)
    else {
      if (!updateOne(next)) apply(next)
      if (changedSamples(next).length) apply(next, false)
      layer.measure()
      if (changedSamples(next).length) isTextStable = false
    }
    queueCheck(isNewCount ? NEW_COUNT_DELAY_MS : SAME_COUNT_DELAY_MS)
    return isNewCount || hasChanged
  }

  layer.setCount = follow
  layer.insert = (index, n) => {
    insert(index, n)
    onEdit()
  }
  layer.remove = (index, n) => {
    remove(index, n)
    onEdit()
  }
  layer.destroy = () => {
    clearTimeout(checkTimer)
    destroy()
  }
  return { changedSamples, follow }
}

type RowGetter = (index: number) => number

// An insert can leave the layer with more rows than the app until its count applies.
export function boundRows(
  count: () => number,
  getRowStart: RowGetter | undefined,
  getRowSize: RowGetter | undefined,
) {
  return {
    getRowStart:
      getRowStart &&
      ((i: number) => {
        const last = count() - 1
        if (i <= last) return getRowStart(i)
        return last < 0 ? 0 : getRowStart(last) + (getRowSize?.(last) ?? 0)
      }),
    getRowSize:
      getRowSize && ((i: number) => (i < count() ? getRowSize(i) : 0)),
  }
}
