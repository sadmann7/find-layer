import { isFindKey } from "../core/support"
import type { TextLayer } from "../core/text-layer"

const MAX_SHIFT = 1000
const MAX_EDITS = 500
const MAX_DIFF = 2000
const MAX_CHECK_EDITS = 50
const MAX_CHECK_SHIFT = 100
const MAX_CHECK_STEPS = 2_000_000
const CHECK_DELAY_MS = 200
const CHECK_REST_RATIO = 20
const MAX_CHECK_REST_MS = 2000
const CHECK_SLICE_MS = 4
const CHECK_PAUSE_MS = 16

export interface RowFollower {
  changedSamples(count: number): number[]
  follow(): boolean
}

export function followRows(
  layer: TextLayer,
  onEdit: () => void,
  appCount: () => number,
  refresh?: () => void,
): RowFollower {
  const { rows, setCount, update, insert, remove, reset, destroy } = layer
  const { batch = (edit: () => void) => edit() } = rows
  const doc = layer.element.ownerDocument
  let isTextStable = true
  let checkTimer: ReturnType<typeof setTimeout> | undefined
  let check: Generator<void, void> | undefined
  let pause = CHECK_PAUSE_MS
  let needsCheck = false
  let nextCheckAt = 0
  let cost = 0
  let rest = 0
  let held: string[] = []
  let latest: string[] = []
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
    editRows(start, count - start - end, next - start - end)
  }

  function editRows(start: number, removed: number, added: number) {
    const gaps =
      !removed || !added
        ? [[start, removed, added]]
        : Math.max(removed, added) <= MAX_DIFF
          ? alignByText(start, removed, added)
          : editsByIndex(start, removed, added)
    const edits = gaps.reduce((sum, [, a, b]) => sum + Math.min(a, b), 0)
    if (edits > MAX_EDITS) return reset(layer.count + added - removed)
    batch(() => {
      for (const [at, removed, added] of gaps) {
        const shared = Math.min(removed, added)
        for (let i = 0; i < shared; i++) update(at + i)
        remove(at + shared, removed - shared)
        insert(at + shared, added - shared)
      }
    })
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

  function shiftRows(start: number, removed: number, added: number) {
    const held = rows.heldText(start)
    const latest = rows.latestText(start)
    const isAligned = (from: number, to: number, n: number) =>
      [1, n >> 1, (n >> 1) + 1].every((k) => k >= n || isSame(from + k, to + k))
    for (let n = 1; n <= MAX_SHIFT; n++) {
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

  function* findCheapestShift(
    start: number,
    best: number,
    mostCommonText: string,
  ) {
    const { length } = held
    let shift = 0
    function* costOf(from: string[], to: string[], n: number) {
      let cost = 0
      for (let i = start; i < length && cost < best; i++) {
        if (i < start + n && to[i] !== mostCommonText) cost++
        if (from[i] !== (i < length - n ? to[i + n] : mostCommonText)) cost++
        if (i % 1000 === 0) yield
      }
      return cost
    }
    const maxShift = Math.min(MAX_CHECK_SHIFT, MAX_CHECK_STEPS / length)
    for (let n = 1; n <= maxShift && start + n < length; n++)
      for (const [from, to, sign] of [
        [held, latest, 1],
        [latest, held, -1],
      ] as const) {
        if (from[start] !== to[start + n]) continue
        const cost = yield* costOf(from, to, n)
        if (cost >= best) continue
        best = cost
        shift = n * sign
      }
    return shift
  }

  function* planEdits(first: number) {
    const edits: (() => void)[] = []
    const counts = new Map<string, number>()
    let mostCommonText = latest[0]
    for (const [i, text] of latest.entries()) {
      const n = (counts.get(text) ?? 0) + 1
      counts.set(text, n)
      if (n > counts.get(mostCommonText)!) mostCommonText = text
      if (i % 1000 === 0) yield
    }
    while (held.at(-1) === latest.at(-1)) {
      held.pop()
      latest.pop()
    }
    const { length } = held
    let changed = 0
    let differing = 0
    for (let i = 0; i < length; i++) {
      if (i % 1000 === 0) yield
      if (held[i] === latest[i]) continue
      const isMany = ++changed > MAX_CHECK_EDITS
      if (isMany && length - i <= MAX_DIFF) {
        edits.push(() => editRows(first + i, length - i, length - i))
        break
      }
      if (changed > MAX_CHECK_EDITS + MAX_EDITS) return [() => reset()]
      if (!differing)
        for (let k = i; k < length; k++) {
          if (held[k] !== latest[k]) differing++
          if (k % 1000 === 0) yield
        }
      const shift = isMany
        ? 0
        : yield* findCheapestShift(i, differing, mostCommonText)
      const n = Math.abs(shift)
      if (!n) {
        differing--
        edits.push(() => {
          update(first + i)
          if (!isSame(first + i, first + i)) canCheck = false
        })
        continue
      }
      const [from, to] = shift > 0 ? [length - n, i] : [i, length - n]
      edits.push(() => {
        remove(first + from, n)
        insert(first + to, n)
        // A row the app updated during the check can have moved too.
        needsCheck = true
      })
      differing = 0
      held.splice(from, n)
      held.splice(to, 0, ...latest.slice(to, to + n))
    }
    return edits
  }

  function* compareRows() {
    held = []
    latest = []
    let at = 0
    while (at < layer.count) {
      const texts = [rows.heldText(at), rows.latestText(at)]
      if (held.length || texts[0] !== texts[1]) {
        held.push(texts[0])
        latest.push(texts[1])
      }
      if (++at % 8 === 0) yield
    }
    if (!held.length) return
    const first = at - held.length
    const [text] = held
    const edits = yield* planEdits(first)
    if (appCount() !== layer.count) return
    // A virtualizer's count can be behind, so this throws before rows move.
    rows.latestText(layer.count - 1)
    const isStale =
      layer.count < at ||
      (first && !isSame(first - 1, first - 1)) ||
      rows.heldText(first) !== text
    if (isStale) needsCheck = true
    else batch(() => edits.forEach((edit) => edit()))
    layer.measure()
    refresh?.()
    rest = 0
  }

  function runCheck() {
    if (!check) {
      needsCheck = false
      cost = 0
      rest = CHECK_REST_RATIO
      check = compareRows()
    }
    const start = performance.now()
    let isDone: boolean | undefined
    try {
      do isDone = check.next().done
      while (!isDone && performance.now() < start + CHECK_SLICE_MS)
    } catch {
      // getText can fail until the new count, which brings another check.
      isDone = true
    }
    cost += performance.now() - start
    if (!isDone) {
      checkTimer = setTimeout(runCheck, pause)
      return
    }
    check = checkTimer = undefined
    pause = CHECK_PAUSE_MS
    nextCheckAt = performance.now() + Math.min(cost * rest, MAX_CHECK_REST_MS)
    if (needsCheck) queueCheck()
  }

  function checkBeforeFind(event: KeyboardEvent) {
    if (!checkTimer || !pause || !isFindKey(event)) return
    clearTimeout(checkTimer)
    check = undefined
    pause = 0
    runCheck()
  }

  function queueCheck() {
    needsCheck = true
    if (!isTextStable || !canCheck) return
    const delay = Math.max(CHECK_DELAY_MS, nextCheckAt - performance.now())
    checkTimer ??= setTimeout(runCheck, delay)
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
      if (changedSamples(next).length) isTextStable = false
      layer.measure()
      if (changedSamples(next).length) apply(next, false)
    }
    queueCheck()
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
  doc.addEventListener("keydown", checkBeforeFind, true)
  layer.destroy = () => {
    doc.removeEventListener("keydown", checkBeforeFind, true)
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
  rowHeight = 24,
) {
  return {
    getRowStart:
      getRowStart &&
      ((i: number) => {
        let row = count()
        if (i < row) return getRowStart(i)
        let size = 0
        while (row--) {
          size += getRowSize?.(row) ?? rowHeight
          const start = getRowStart(row)
          if (start > 0 || !row) return (start || 0) + size
        }
        return 0
      }),
    getRowSize:
      getRowSize && ((i: number) => (i < count() ? getRowSize(i) : 0)),
  }
}
