import {
  memo,
  startTransition,
  use,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { useVirtualizer } from "@tanstack/react-virtual"
import {
  List as WindowList,
  type ListImperativeAPI,
  type RowComponentProps,
} from "react-window"
import type { TextLayer } from "find-layer"
import {
  useReactWindowTextLayer,
  useTanstackTextLayer,
  useTextLayer,
} from "../../src/react/index.ts"
import { createTextLayer } from "../../src/core/index.ts"
import { followRows } from "../../src/adapters/edits.ts"
import { wrapText } from "../../src/wrap/index.ts"

interface ListProps {
  initial: string[]
  kind: string
  pending?: Promise<void>
  onRender(
    layer: TextLayer | null,
    setRows: (rows: string[]) => void,
    count: number,
  ): void
}

const ROW = 20

function useKind(kind: string, rows: string[]) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const common = {
    containerRef,
    rowHeight: ROW,
    getText: (i: number) => rows[i],
    wrap: kind.endsWith("wrap") ? wrapText : undefined,
  }
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
  })
  const layer = kind.startsWith("tanstack")
    ? useTanstackTextLayer(virtualizer, common)
    : useTextLayer({ ...common, count: rows.length, scrollRef })
  return { layer, scrollRef, containerRef }
}

function Pending({ until }: { until: Promise<void> }) {
  use(until)
  return null
}

function List({ initial, kind, pending, onRender }: ListProps) {
  const [rows, setRows] = useState(initial)
  const { layer, scrollRef, containerRef } = useKind(kind, rows)
  onRender(layer, setRows, rows.length)
  return (
    <div ref={scrollRef} style={{ height: 100, width: 300, overflow: "auto" }}>
      <div
        ref={containerRef}
        style={{ position: "relative", height: rows.length * ROW }}
      />
      {pending && rows.length !== initial.length && <Pending until={pending} />}
    </div>
  )
}

function WindowRow({ style, index }: RowComponentProps) {
  return <div style={style} data-row={index} />
}

function VaryingList({ initial, onRender }: ListProps) {
  const [rows, setRows] = useState(initial)
  const listRef = useRef<ListImperativeAPI>(null)
  const rowHeight = (i: number) => (rows[i] === "closed" ? ROW * 3 : ROW)
  const layer = useReactWindowTextLayer({
    listRef,
    count: rows.length,
    getText: (i) => rows[i],
    rowHeight,
  })
  onRender(layer, setRows, rows.length)
  return (
    <WindowList
      listRef={listRef}
      rowComponent={WindowRow}
      rowCount={rows.length}
      rowHeight={rowHeight}
      rowProps={{}}
      style={{ height: 200, width: 300 }}
    />
  )
}

const frame = () => new Promise(requestAnimationFrame)

export async function mountRows(
  kind: string,
  initial: string[],
  pending?: Promise<void>,
) {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  let rows = initial
  let renderedCount = 0
  let setRows: (rows: string[]) => void
  const Rows = kind === "react-window" ? VaryingList : List
  const layer = await new Promise<TextLayer>((resolve) => {
    root.render(
      <Rows
        initial={initial}
        kind={kind}
        pending={pending}
        onRender={(nextLayer, set, count) => {
          setRows = set
          renderedCount = count
          if (nextLayer) resolve(nextLayer)
        }}
      />,
    )
  })
  const wrongRow = () =>
    layer.count === rows.length
      ? rows.findIndex((text, i) => layer.rows.heldText(i) !== text)
      : rows.length
  return {
    layer,
    renderedCount: () => renderedCount,
    setRows: (next: string[]) => flushSync(() => setRows(next)),
    startRows: (next: string[]) => startTransition(() => setRows(next)),
    async change(next: string[]) {
      rows = next
      flushSync(() => setRows(next))
      const end = performance.now() + 3000
      while (wrongRow() >= 0 && performance.now() < end) await frame()
      return wrongRow()
    },
    destroy() {
      root.unmount()
      host.remove()
    },
  }
}

export async function moveTallRow() {
  const rows = Array.from({ length: 1000 }, (_, i) =>
    i === 510 ? "closed" : "open",
  )
  const list = await mountRows("react-window", rows)
  const row = await list.change([...rows.slice(5), ...rows.slice(0, 5)])
  const scroller = list.layer.element.parentElement!
  scroller.scrollTop = 503 * ROW
  for (let i = 0; i < 3; i++) await frame()
  const { top } = scroller
    .querySelector('[data-row="507"]')!
    .getBoundingClientRect()
  const text = list.layer.select(507, 0, 0, 4)!.getBoundingClientRect()
  list.destroy()
  return { row, isInPlace: text.top >= top && text.bottom <= top + ROW }
}

export async function correctBeforeCommit() {
  let finish = () => {}
  const pending = new Promise<void>((resolve) => (finish = resolve))
  let rows = Array.from({ length: 1000 }, (_, i) => `Message ${i}`)
  const list = await mountRows("tanstack-wrap", rows, pending)
  for (let i = 0; i < 3; i++) await frame()
  const end = performance.now() + 3000
  let isAhead = false
  let isCorrected = false
  for (let row = 700; row < 710 && !isAhead; row++) {
    rows = rows.with(row, "Edited")
    list.setRows(rows)
    list.startRows([...rows, "New"])
    while (
      list.layer.rows.heldText(row) !== "Edited" &&
      performance.now() < end
    ) {
      isAhead = list.renderedCount() > rows.length
      await frame()
    }
    isCorrected = list.layer.rows.heldText(row) === "Edited"
  }
  const { count } = list.layer
  finish()
  await frame()
  rows = [...rows, "New"]
  const wrongRows = [
    await list.change(rows),
    await list.change(["Top", ...rows]),
  ]
  list.destroy()
  return { isAhead, isCorrected, count, wrongRows }
}

export async function resizeBeforeCommit(
  kind: string,
  framesBefore: number,
  change: "add" | "drop",
) {
  const errors: string[] = []
  const onError = (event: ErrorEvent) => void errors.push(event.message)
  addEventListener("error", onError)
  let finish = () => {}
  const pending = new Promise<void>((resolve) => (finish = resolve))
  const rows = Array.from({ length: 1000 }, (_, i) => `Message ${i}`)
  const next = change === "add" ? ["Top", ...rows] : rows.slice(1)
  const list = await mountRows(kind, rows, pending)
  for (let i = 0; i < framesBefore; i++) await frame()
  list.startRows(next)
  const end = performance.now() + 3000
  while (list.renderedCount() === rows.length && performance.now() < end)
    await new Promise((resolve) => setTimeout(resolve))
  const isAhead = list.renderedCount() === next.length
  list.layer.element.parentElement!.style.width = "200px"
  for (let i = 0; i < 3; i++) await frame()
  const { count } = list.layer
  finish()
  const wrongRow = await list.change(next)
  list.destroy()
  removeEventListener("error", onError)
  return { isAhead, count, wrongRow, errors }
}

const shared: { rows: string[]; layer: TextLayer | null } = {
  rows: [],
  layer: null,
}
const getSharedText = (i: number) => shared.rows[i] ?? ""

const LayerOnly = memo(function LayerOnly({
  virtualizer,
  containerRef,
}: {
  virtualizer: Parameters<typeof useTanstackTextLayer>[0]
  containerRef: RefObject<HTMLDivElement | null>
}) {
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    rowHeight: ROW,
    getText: getSharedText,
  })
  useLayoutEffect(() => {
    shared.layer = layer
  })
  return null
})

function SplitList({ count }: { count: number }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
  })
  return (
    <div ref={scrollRef} style={{ height: 100, overflow: "auto" }}>
      <div
        ref={containerRef}
        style={{ position: "relative", height: count * ROW }}
      />
      <LayerOnly virtualizer={virtualizer} containerRef={containerRef} />
    </div>
  )
}

export async function changeAroundMemo() {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const counts = []
  for (const count of [1000, 1001, 900, 0, 50]) {
    shared.rows = Array.from({ length: count }, (_, i) => `Message ${i}`)
    flushSync(() => root.render(<SplitList count={count} />))
    for (let i = 0; i < 60 && shared.layer?.count !== count; i++) await frame()
    counts.push(shared.layer?.count)
  }
  root.unmount()
  host.remove()
  return counts
}

function seededRandom(seed: number) {
  return (max: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % max
  }
}

export async function changeAtRandom(kind: string, seed: number) {
  const random = seededRandom(seed)
  const pick = (n: number) =>
    Array.from(
      { length: n },
      () => ["open", "open", "open", "closed"][random(4)],
    )
  let rows = pick(300)
  const list = await mountRows(kind, rows)
  for (let step = 0; step < 15; step++) {
    const before = rows
    for (let i = random(3); i >= 0; i--) {
      const added = pick(random(4))
      rows = rows.toSpliced(random(rows.length + 1), random(4), ...added)
    }
    const row = await list.change(rows)
    if (row >= 0) return { seed, step, row, before, rows }
  }
  list.destroy()
}

export async function changeBeforeCount(change: "add" | "drop") {
  const container = document.body.appendChild(document.createElement("div"))
  const rows = Array.from({ length: 1000 }, (_, i) => `Message ${i}`)
  const layer = wrapText({
    container,
    scrollElement: window,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const match = layer.select(990, 0, 0, 7)!
  followRows(
    layer,
    () => {},
    () => rows.length,
  ).follow()
  if (change === "add")
    rows.unshift(...rows.slice(0, 20).map((text) => `Older ${text}`))
  else rows.shift()
  await new Promise((resolve) => setTimeout(resolve, 1500))
  layer.setCount(rows.length)
  const isCurrent = rows.every((text, i) => layer.rows.heldText(i) === text)
  const place = layer.rowOf(match.startContainer)
  layer.destroy()
  return { isCurrent, count: layer.count, place }
}

export async function changeOutOfView() {
  const scroller = document.body.appendChild(document.createElement("div"))
  scroller.style.cssText = "position: relative; height: 200px; overflow: auto"
  let rows = Array.from({ length: 100 }, (_, i) => `Message ${i}`)
  rows[0] = "Tall message"
  const sizeOf = (i: number) => (rows[i] === "Tall message" ? 100 : ROW)
  const layer = wrapText({
    container: scroller,
    scrollElement: scroller,
    count: rows.length,
    getText: (i) => rows[i],
    getRowStart: (i) => rows.slice(0, i).reduce((y, _, j) => y + sizeOf(j), 0),
    getRowSize: sizeOf,
  })
  const follower = followRows(
    layer,
    () => {},
    () => rows.length,
  )
  const below = layer.rows.inView()[1] + 1
  rows = rows.with(0, "Short").with(below, "Edited")
  follower.follow()
  const isBelowInView = layer.rows.inView()[1] >= below
  const isBelowCurrent = layer.rows.heldText(below) === "Edited"
  rows = rows.toReversed()
  follower.follow()
  const isCurrent = rows.every((text, i) => layer.rows.heldText(i) === text)
  layer.destroy()
  scroller.remove()
  return { isBelowInView, isBelowCurrent, isCurrent }
}

export function addBeforeDropping(isWrapped: boolean) {
  const container = document.body.appendChild(document.createElement("div"))
  let rows = Array.from({ length: 260 }, (_, i) => ({ text: `Message ${i}` }))
  const layer = (isWrapped ? wrapText : createTextLayer)({
    container,
    scrollElement: window,
    count: rows.length,
    getText: (i) => rows[i].text,
  })
  const follower = followRows(
    layer,
    () => {},
    () => rows.length,
  )
  const added = Array.from({ length: 110 }, (_, i) => ({ text: `New ${i}` }))
  rows = [...rows.slice(0, 110), ...added, ...rows.slice(110, 150)]
  follower.follow()
  const isCurrent = rows.every(({ text }, i) => layer.rows.heldText(i) === text)
  const { count } = layer
  layer.destroy()
  return { count, isCurrent }
}

export async function changeWhileComparing() {
  const container = document.body.appendChild(document.createElement("div"))
  let rows = Array.from({ length: 12_000 }, (_, i) => `Message ${i}`)
  let changesAt = -1
  const layer = wrapText({
    container,
    scrollElement: window,
    count: rows.length,
    getText(i) {
      if (i === changesAt) {
        changesAt = -1
        rows = [...rows.slice(2), "New 1", "New 2"]
      }
      return rows[i]
    },
  })
  const match = layer.select(9000, 0, 0, 7)!
  const follower = followRows(
    layer,
    () => {},
    () => rows.length,
  )
  follower.follow()
  changesAt = 6001
  await new Promise((resolve) => setTimeout(resolve, 400))
  follower.follow()
  const place = layer.rowOf(match.startContainer)
  const isCurrent = rows.every((text, i) => layer.rows.heldText(i) === text)
  layer.destroy()
  return { isCurrent, place }
}

export function sortRows() {
  const container = document.body.appendChild(document.createElement("div"))
  let rows = Array.from({ length: 600 }, (_, i) => `Message ${i}`)
  const layer = wrapText({
    container,
    scrollElement: window,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const follower = followRows(
    layer,
    () => {},
    () => rows.length,
  )
  follower.follow()
  rows = [
    ...rows.filter((_, i) => i % 3),
    ...rows.filter((_, i) => i % 3 === 0),
  ]
  const request = window.requestAnimationFrame
  let measures = 0
  window.requestAnimationFrame = (run) => {
    measures++
    return request(run)
  }
  follower.follow()
  window.requestAnimationFrame = request
  const isCurrent = rows.every((text, i) => layer.rows.heldText(i) === text)
  layer.destroy()
  return { isCurrent, measures }
}

const MANY = 100_000
const STATUSES = ["open", "open", "closed", "pending"]

function mountMany(getText = (row: string) => row) {
  const scroller = document.body.appendChild(document.createElement("div"))
  scroller.style.cssText = "position: relative; height: 200px; overflow: auto"
  const random = seededRandom(1)
  let rows = Array.from({ length: MANY }, () => STATUSES[random(4)])
  let isFollowing = false
  let reads = 0
  let checks = 0
  const layer = createTextLayer({
    container: scroller,
    scrollElement: scroller,
    count: MANY,
    getText(i) {
      if (isFollowing) return rows[i]
      reads++
      if (i === MANY - 1) checks++
      return getText(rows[i])
    },
  })
  const follower = followRows(
    layer,
    () => {},
    () => MANY,
  )
  const until = async (isDone: () => boolean) => {
    const start = performance.now()
    while (!isDone() && performance.now() < start + 60_000) await frame()
    return performance.now() - start
  }
  return {
    layer,
    until,
    rows: () => rows,
    reads: () => reads,
    change(next: string[]) {
      rows = next
      isFollowing = true
      follower.follow()
      isFollowing = false
    },
    edit(edits: [row: number, text: string][]) {
      const next = [...rows]
      for (const [row, text] of edits) next[row] = text
      this.change(next)
      const [[row, text]] = edits
      return () => until(() => layer.rows.heldText(row) === text)
    },
    async check(next = rows) {
      const done = checks + 1
      this.change(next)
      await until(() => checks >= done)
    },
    wrongRow: (from = 0) =>
      rows.findIndex((text, i) => i >= from && layer.rows.heldText(i) !== text),
    destroy() {
      layer.destroy()
      scroller.remove()
    },
  }
}

function spin(times: number) {
  let n = 0
  for (let i = 0; i < times; i++) n += Math.sqrt(i)
  return n
}

export async function editAfterCheck(hasFindKey: boolean) {
  const start = performance.now()
  spin(2e7)
  const times = (2e7 * 0.004) / (performance.now() - start)
  const list = mountMany((row) => (spin(times) < 0 ? "" : row))
  await list.check()
  const arrives = list.edit([[MANY / 2, "edited"]])
  const reads = list.reads()
  if (hasFindKey)
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "f", ctrlKey: true }),
    )
  const hasStarted = list.reads() > reads
  const wait = await list.until(() => list.reads() > reads)
  await arrives()
  const wrongRow = list.wrongRow()
  list.destroy()
  return { wait, hasStarted, wrongRow }
}

export async function longestTask(edits: number) {
  const list = mountMany()
  await list.check()
  const { setTimeout } = window
  let longest = 0
  window.setTimeout = ((run: (at: number) => void, ms: number, at: number) =>
    setTimeout(() => {
      const start = performance.now()
      run(at)
      longest = Math.max(longest, performance.now() - start)
    }, ms)) as typeof window.setTimeout
  const tasks = []
  for (let round = 0; round < 5; round++) {
    longest = 0
    const changes = Array.from({ length: edits }, (_, k): [number, string] => [
      100 + round + k * Math.floor((MANY - 200) / edits),
      `edited ${round} ${k}`,
    ])
    await list.edit(changes)()
    tasks.push(longest)
  }
  window.setTimeout = setTimeout
  const wrongRow = list.wrongRow()
  list.destroy()
  return { task: tasks.toSorted((a, b) => a - b)[2], tasks, wrongRow }
}

export async function moveAfterComparing() {
  const list = mountMany()
  await list.check()
  let wrongRow = -1
  for (let round = 0; round < 5; round++) {
    const at = 50_000 + round * 1000
    await list.check(
      list
        .rows()
        .toSpliced(at, 0, "open")
        .toSpliced(at + 9000, 1)
        .with(1000, `started ${round}`),
    )
    list.change(list.rows().with(0, `first ${round}`).with(1, `next ${round}`))
    // The row changes again out of view, where the layer can't see it yet.
    list.edit([[1000, `done ${round}`]])
    if (list.wrongRow(1001) >= 0) throw new Error("The rows didn't move")
    const end = performance.now() + 250
    while (performance.now() < end) {
      wrongRow = Math.max(wrongRow, list.wrongRow(1001))
      await frame()
    }
    await list.check()
  }
  list.destroy()
  return wrongRow
}
