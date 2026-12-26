import type { TextLayer } from "../core/text-layer"

const SPREAD = 8
const MAX_SHIFT = 1000
const MAX_EDITS = 1000

export interface RowFollower {
  /** Compares a few rows with the app's, and returns the ones that differ. */
  sample(count: number): number[]
  /** Applies what changed at the same count, and returns whether anything did. */
  follow(): boolean
}

/**
 * Makes `setCount` bring the layer to the app's rows, wherever they changed.
 * Rows that stayed keep their text nodes, so Find keeps its match in them.
 */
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
    for (let k = 1; k <= SPREAD; k++)
      picked.add(Math.ceil((kept * k) / SPREAD) - 1)
    return Array.from(picked).filter((i) => !isSame(i, i))
  }

  function apply(next: number, canShift = true) {
    const { count } = layer
    const kept = Math.min(count, next)
    let start = 0
    while (start < kept && isSame(start, start)) start++
    let end = 0
    while (end < kept - start && isSame(count - 1 - end, next - 1 - end)) end++
    const removed = count - start - end
    const added = next - start - end
    if (removed && added) {
      if (canShift && shift(start, removed, added)) return apply(next, false)
      const edited: number[] = []
      const shared = start + Math.min(removed, added)
      for (let i = start; i < shared && edited.length <= MAX_EDITS; i++)
        if (!isSame(i, i)) edited.push(i)
      if (edited.length > MAX_EDITS) return reset(next)
      edited.forEach(update)
      start = shared
    }
    remove(start, count - end - start)
    insert(start, next - end - start)
  }

  // A log with a size limit drops rows at one end as it gains them at the other.
  function shift(start: number, removed: number, added: number) {
    const held = rows.held(start)
    const latest = rows.latest(start)
    const isAligned = (from: number, to: number, n: number) =>
      isSame(from + n - 1, to + n - 1) && isSame(from + (n >> 1), to + (n >> 1))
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
    let changed: number[]
    try {
      changed = sample(next)
    } catch {
      // Until a virtualizer has the new count, getText can fail for rows that are gone.
      if (next !== layer.count) setCount(next)
      return false
    }
    const added = next - layer.count
    const isChanged = added !== 0 || changed.length > 0
    if (added > 0 && !changed.length) setCount(next)
    else if (!added && changed.length === 1) update(changed[0])
    else if (isChanged && canCompare) apply(next)
    else if (isChanged) setCount(next)
    // Text that differs on every read would edit the layer on every render.
    if (changed.length && sample(next).length) canCompare = false
    return isChanged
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
