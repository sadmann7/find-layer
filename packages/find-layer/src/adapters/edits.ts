import type { TextLayer } from "../core/text-layer"

const MAX_SHIFT = 1000
const MAX_EDITS = 500
const MAX_DIFF = 2000

export interface RowFollower {
  sample(count: number): number[]
  follow(): boolean
}

export function followRows(layer: TextLayer, onEdit: () => void): RowFollower {
  const { rows, setCount, update, insert, remove, reset } = layer
  let canCompare = true

  const isSame = (held: number, latest: number) =>
    rows.held(held) === rows.latest(latest)

  // Adding or removing rows anywhere moves the last one, so a filter shows there.
  function sample(count: number) {
    const kept = Math.min(count, layer.count)
    const picked = new Set<number>()
    if (!kept || !canCompare) return []
    const [first, last] = rows.inView()
    for (let i = first; i <= last && i < kept; i++) picked.add(i)
    const spread = count === layer.count ? 8 : 32
    for (let k = 1; k <= spread; k++)
      picked.add(Math.ceil((kept * k) / spread) - 1)
    return Array.from(picked).filter((i) => !isSame(i, i))
  }

  // Fixes a list whose sampled rows show at most one edit, in place.
  function settle(next: number) {
    const changed = sample(next)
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
    if (canShift && start < kept && shift(start, count - start, next - start)) {
      if (!settle(next)) apply(next, false)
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
          ? diff(start, removed, added)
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

  // Lines up rows whose text the layer holds once, so rows that stayed keep
  // their text nodes and Find's match.
  function diff(start: number, removed: number, added: number) {
    const held = Array.from({ length: removed }, (_, i) => rows.held(start + i))
    const latest = Array.from({ length: added }, (_, i) =>
      rows.latest(start + i),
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
      // A row that moved ahead of its neighbors would cost them their place.
      if (place >= from && !(next >= from && next < place)) close(place, k)
    })
    close(removed, added)
    return gaps
  }

  // A log with a size limit drops rows at one end as it gains them at the other.
  function shift(start: number, removed: number, added: number) {
    const held = rows.held(start)
    const latest = rows.latest(start)
    const isAligned = (from: number, to: number, n: number) =>
      [1, n >> 1, (n >> 1) + 1].every((k) => k >= n || isSame(from + k, to + k))
    for (let n = 1; n <= MAX_SHIFT; n++) {
      if (
        n < removed &&
        rows.held(start + n) === latest &&
        isAligned(start + n, start, Math.min(removed - n, added))
      ) {
        remove(start, n)
        return true
      }
      if (
        n < added &&
        rows.latest(start + n) === held &&
        isAligned(start, start + n, Math.min(removed, added - n))
      ) {
        insert(start, n)
        return true
      }
    }
    return false
  }

  function follow(next = layer.count) {
    const isNewCount = next !== layer.count
    let hasChanged: boolean
    try {
      hasChanged = sample(next).length > 0
    } catch {
      // Until a virtualizer has the new count, getText can fail for rows that are gone.
      if (isNewCount) setCount(next)
      return false
    }
    if (!hasChanged) setCount(next)
    else {
      if (!settle(next)) apply(next)
      layer.measure()
      // Text that differs on every read would edit the layer on every render.
      if (sample(next).length) canCompare = false
    }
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
  return { sample, follow }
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
