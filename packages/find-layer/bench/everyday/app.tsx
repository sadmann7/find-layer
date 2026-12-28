// Four small React apps at everyday sizes, each with and without find-layer:
// ?app=list|grid|table|chat, ?n= rows, ?fl=0 to leave the layer out.
import { useVirtualizer } from "@tanstack/react-virtual"
import { marked } from "marked"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import type { TextLayer } from "find-layer"
import { appText } from "find-layer/app-text"
import { mouseSelection } from "find-layer/mouse-selection"
import { useTanstackTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"
import { makeMessages } from "../../test/page/src/chat-data.ts"

interface Row {
  id: string
  cells: string[]
}

const params = new URLSearchParams(location.search)
const app = params.get("app") ?? "list"
const n = Number(params.get("n") ?? 2000)
const hasLayer = params.get("fl") !== "0"
const groupSize = Number(params.get("gs")) || undefined
const WORD = "mango" + "trio"
const ROW = app === "table" ? 36 : 32
const GRID_COLUMNS = "90px 180px 1fr 110px 90px 110px"
const TABLE_COLUMNS = "90px 180px 1fr 110px 90px"

const companies =
  "Acme Globex Initech Umbrella Hooli Stark Wayne Wonka Soylent Cyberdyne Tyrell Aperture Vandelay Dunder Pied Massive Oscorp Gringotts Monarch".split(
    " ",
  )
const words =
  "renewal pending review of the annual plan after a late payment and one refund for seats that were added during the trial period last spring".split(
    " ",
  )
const statuses = ["Paid", "Open", "Overdue", "Draft"]

function randomFrom(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647
}

const matchRows = (count: number) =>
  [0.305, 0.61, 0.9].map((part) => Math.floor(count * part) + 7)

function makeRows(count: number, seed: number, prefix = "INV"): Row[] {
  const random = randomFrom(seed)
  const matches = matchRows(count)
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]
  return Array.from({ length: count }, (_, i) => {
    const note = Array.from({ length: 6 }, () => pick(words)).join(" ")
    const customer =
      i % 20 === 3 ? "Mango Farms" : `${pick(companies)} ${pick(companies)}`
    const cells = [
      `${prefix}-${100000 + i}`,
      customer,
      matches.includes(i) ? `${note} ${WORD}` : note,
      `$${(random() * 9000 + 100).toFixed(2)}`,
      pick(statuses),
      `2026-${String(1 + Math.floor(random() * 12)).padStart(2, "0")}-${String(1 + Math.floor(random() * 28)).padStart(2, "0")}`,
    ]
    return { id: cells[0], cells }
  })
}

function makeChat(count: number, seed: number): Row[] {
  const { messages } = makeMessages(count, WORD)
  return messages.map((message, i) => ({
    id: `${seed}-${message.id}`,
    cells: [
      i % 20 === 3 ? `${message.text} Ask mango farms.` : message.text,
      message.isMine ? "1" : "",
    ],
  }))
}

const make = app === "chat" ? makeChat : makeRows
const initial = make(n, 7)
const other = make(n, 13, "ORD")
const sorted = initial
  .slice()
  .sort((a, b) =>
    a.cells[1] < b.cells[1] ? -1 : a.cells[1] > b.cells[1] ? 1 : 0,
  )
const filtered = initial.filter(
  (row) =>
    row.cells[0].includes("mango") ||
    row.cells[1].startsWith("Mango") ||
    row.cells[1].startsWith("Acme"),
)

const useLayer: typeof useTanstackTextLayer = hasLayer
  ? useTanstackTextLayer
  : () => null

let layer: TextLayer | null = null
let setRows: (next: Row[]) => void
let setTick: (next: (old: number) => number) => void
let setMounted: (next: boolean) => void
let rows = initial

interface AppProps {
  rows: Row[]
  onLayer(layer: TextLayer | null): void
}

function useScroller(count: number, size: number) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => size,
    overscan: 4,
  })
  return { scrollRef, containerRef, virtualizer }
}

function rowStyle(start: number): CSSProperties {
  return { top: start, height: ROW }
}

function ListApp({ rows, onLayer }: AppProps) {
  const { scrollRef, containerRef, virtualizer } = useScroller(rows.length, ROW)
  const layer = useLayer(virtualizer, {
    containerRef,
    getText: (i) => `${rows[i].cells[1]} · ${rows[i].cells[2]}`,
    rowHeight: ROW,
  })
  useEffect(() => onLayer(layer), [layer, onLayer])
  return (
    <div ref={scrollRef} id="scroller" className="scroller">
      <div
        ref={containerRef}
        className="track"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            data-index={item.index}
            className={item.index % 2 ? "row odd" : "row"}
            style={rowStyle(item.start)}
          >
            {hasLayer
              ? null
              : `${rows[item.index].cells[1]} · ${rows[item.index].cells[2]}`}
          </div>
        ))}
      </div>
    </div>
  )
}

function GridApp({ rows, onLayer }: AppProps) {
  const { scrollRef, containerRef, virtualizer } = useScroller(rows.length, ROW)
  const [editing, setEditing] = useState<string | null>(null)
  const layer = useLayer(virtualizer, {
    containerRef,
    getText: (i) => rows[i].cells,
    rowHeight: ROW,
    groupSize,
    columns: GRID_COLUMNS,
    cellPadding: 8,
    selectable: mouseSelection,
    ariaHidden: true,
  })
  useEffect(() => onLayer(layer), [layer, onLayer])
  return (
    <div
      ref={scrollRef}
      id="scroller"
      className="scroller"
      role="grid"
      aria-label="Invoices"
      aria-rowcount={rows.length}
    >
      <div
        ref={containerRef}
        className="track"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            data-index={item.index}
            role="row"
            aria-rowindex={item.index + 1}
            className={item.index % 2 ? "row grid odd" : "row grid"}
            style={{
              ...rowStyle(item.start),
              gridTemplateColumns: GRID_COLUMNS,
            }}
          >
            {rows[item.index].cells.map((text, c) => {
              const key = `${rows[item.index].id}:${c}`
              return (
                <div
                  key={c}
                  role="gridcell"
                  className="cell"
                  aria-label={hasLayer ? text : undefined}
                  onDoubleClick={() => setEditing(key)}
                >
                  {editing === key ? (
                    <input
                      autoFocus
                      defaultValue={text}
                      onBlur={() => setEditing(null)}
                    />
                  ) : hasLayer ? null : (
                    text
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

const tableCells = [0, 1, 2, 3, 4]

function TableApp({ rows, onLayer }: AppProps) {
  const { scrollRef, containerRef, virtualizer } = useScroller(rows.length, ROW)
  const layer = useLayer(virtualizer, {
    containerRef,
    getText: (i) => tableCells.map((c) => rows[i].cells[c]),
    rowHeight: ROW,
    groupSize,
    visibleText: appText(),
  })
  useEffect(() => onLayer(layer), [layer, onLayer])
  return (
    <div ref={scrollRef} id="scroller" className="scroller">
      <div
        ref={containerRef}
        className="track"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            data-index={item.index}
            className={item.index % 2 ? "row grid odd" : "row grid"}
            style={{
              ...rowStyle(item.start),
              gridTemplateColumns: TABLE_COLUMNS,
            }}
          >
            {tableCells.map((c) => (
              <span
                key={c}
                className={`cell c${c} ${c === 4 ? rows[item.index].cells[4] : ""}`}
              >
                {rows[item.index].cells[c]}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

const html = new Map<string, string>()

function toHtml(text: string) {
  let parsed = html.get(text)
  if (parsed === undefined) {
    parsed = marked.parse(text, { async: false, gfm: true })
    if (html.size > 2000) html.clear()
    html.set(text, parsed)
  }
  return parsed
}

const template = document.createElement("template")

function toNode(text: string) {
  template.innerHTML = toHtml(text)
  return template.content
}

function ChatApp({ rows, onLayer }: AppProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: (i) => rows[i].id,
    estimateSize: () => 90,
    overscan: 4,
  })
  const layer = useLayer(virtualizer, {
    containerRef,
    wrap: wrapText,
    getText: (i) => toNode(rows[i].cells[0]),
    getRowClass: (i) => `bubble message-text${rows[i].cells[1] ? " mine" : ""}`,
    getRowId: (i) => `text-${rows[i].id}`,
  })
  useEffect(() => onLayer(layer), [layer, onLayer])
  const previous = useRef(rows)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = rows
    if (!layer || before === rows || before.length !== rows.length) return
    for (let i = 0; i < rows.length; i++)
      if (before[i] !== rows[i] && before[i].id === rows[i].id) layer.update(i)
  }, [layer, rows])
  return (
    <div ref={scrollRef} id="scroller" className="scroller chat">
      <div
        ref={containerRef}
        className="track"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const [text, isMine] = rows[item.index].cells
          return (
            <article
              key={item.key}
              ref={virtualizer.measureElement}
              data-index={item.index}
              className={isMine ? "message mine" : "message"}
              style={{ top: item.start }}
            >
              <h3>{isMine ? "You" : "Sam"}</h3>
              <div className={isMine ? "bubble mine" : "bubble"}>
                <div
                  className={
                    hasLayer ? "message-text app-text" : "message-text"
                  }
                  dangerouslySetInnerHTML={{ __html: toHtml(text) }}
                />
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

const apps = { list: ListApp, grid: GridApp, table: TableApp, chat: ChatApp }
const App = apps[app as keyof typeof apps]

let onReady: (() => void) | undefined

function handleLayer(next: TextLayer | null) {
  layer = next
  if (next) onReady?.()
}

function Shell() {
  const [current, setCurrent] = useState(initial)
  const [tick, setTickState] = useState(0)
  const [isMounted, setIsMounted] = useState(true)
  useLayoutEffect(() => {
    setRows = (next) => setCurrent((rows = next))
    setTick = setTickState
    setMounted = setIsMounted
  }, [])
  return (
    <>
      <p id="tick">Updated {tick} times</p>
      {isMounted && <App rows={current} onLayer={handleLayer} />}
    </>
  )
}

const now = () => performance.now()
const scroller = () => document.getElementById("scroller")!

function frameStart() {
  return new Promise<number>((done) => requestAnimationFrame(() => done(now())))
}

const channel = new MessageChannel()
let afterFrame: (() => void) | undefined
channel.port1.addEventListener("message", () => afterFrame?.())
channel.port1.start()

function task() {
  return new Promise<void>((done) => {
    afterFrame = done
    channel.port2.postMessage(0)
  })
}

async function frameWork() {
  const start = await frameStart()
  await task()
  return now() - start
}

async function timed(run: () => void) {
  const frame = frameStart()
  const t0 = now()
  run()
  const sync = now() - t0
  const start = await frame
  await task()
  const first = now() - start
  let late = 0
  for (let k = 0; k < 10; k++) late += await frameWork()
  return { sync, frame: first, late }
}

const edit = (next: Row[]) => timed(() => flushSync(() => setRows(next)))

function visibleRow() {
  const top = scroller().getBoundingClientRect().top
  for (const el of scroller().querySelectorAll<HTMLElement>("[data-index]"))
    if (el.getBoundingClientRect().top >= top) return Number(el.dataset.index)
  return 0
}

let added = 0

function newRow(): Row {
  const [row] = make(1, 1000 + added++, "NEW")
  return { id: `new-${added}`, cells: row.cells }
}

const at = { top: () => 0, mid: () => rows.length >> 1, end: () => rows.length }

const ops = {
  cell() {
    const i = visibleRow() + 2
    const row = rows[i]
    const cells = row.cells.slice()
    const c = app === "chat" ? 0 : 2
    cells[c] = `${cells[c]} edited${added++}`
    return edit(rows.map((old, k) => (k === i ? { ...row, cells } : old)))
  },
  insert(where: keyof typeof at) {
    const i = at[where]()
    return edit([...rows.slice(0, i), newRow(), ...rows.slice(i)])
  },
  remove(where: keyof typeof at) {
    const i = Math.min(at[where](), rows.length - 1)
    const k = where === "end" ? i : i
    return edit(rows.filter((_, index) => index !== k))
  },
  sort: () => edit(sorted),
  filter: () => edit(filtered),
  replace: () => edit(other),
  restore: () => edit(initial),
}

const scrollStarts: number[] = []
document.addEventListener("scroll", () => scrollStarts.push(now()), true)

async function scroll(step: number, frames: number) {
  const el = scroller()
  const out: number[][] = []
  let direction = 1
  await frameWork()
  for (let k = 0; k < frames; k++) {
    const max = el.scrollHeight - el.clientHeight
    if (
      el.scrollTop + step * direction > max ||
      el.scrollTop + step * direction < 0
    )
      direction = -direction
    scrollStarts.length = 0
    el.scrollTop += step * direction
    const start = await frameStart()
    await task()
    out.push([start, now() - (scrollStarts[0] ?? start)])
  }
  return out
}

async function rerender(times: number) {
  const out: number[][] = []
  for (let k = 0; k < times; k++) {
    const start = await frameStart()
    flushSync(() => setTick((old) => old + 1))
    const sync = now() - start
    await task()
    out.push([start, sync, now() - start])
  }
  return out
}

async function remount(times: number) {
  for (let k = 0; k < times; k++) {
    flushSync(() => setMounted(false))
    await frameWork()
    flushSync(() => setMounted(true))
    await frameWork()
    await frameWork()
  }
}

function isInView(index: number) {
  const el = scroller().querySelector(`[data-index="${index}"]`)
  if (!el) return false
  const view = scroller().getBoundingClientRect()
  const box = el.getBoundingClientRect()
  return box.bottom > view.top && box.top < view.bottom
}

async function waitRow(index: number, timeout: number) {
  const end = now() + timeout
  while (now() < end) {
    await frameStart()
    if (isInView(index)) {
      await task()
      return performance.timeOrigin + now()
    }
  }
  return null
}

let frames: number[][] | undefined

async function record() {
  const mine: number[][] = []
  frames = mine
  for (;;) {
    const start = await frameStart()
    await task()
    if (frames !== mine) return
    mine.push([performance.timeOrigin + start, now() - start])
  }
}

function stopRecording() {
  const out = frames
  frames = undefined
  return out
}

const root = createRoot(document.getElementById("root")!)
const ready = new Promise<void>((done) => {
  onReady = done
  if (!hasLayer) done()
})
const longTasks: number[][] = []
try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      longTasks.push([entry.startTime, entry.duration])
  }).observe({ type: "longtask" })
} catch {
  // Only Chromium reports long tasks.
}
if (params.get("late") === "1") {
  if (document.readyState !== "complete")
    await new Promise((done) => addEventListener("load", done, { once: true }))
  await frameWork()
  await frameWork()
}
// Without automation attached, the window title is the only way to read the page.
if (params.get("probe") === "1") {
  const seen = { blur: 0, key: 0, focusAtMount: document.hasFocus() }
  const unread = () =>
    document.querySelectorAll(".fl-layer .fl-row:empty").length
  let atBlur = -1
  let atKey = -1
  // Capture on window runs before the layer's own listeners read the rest.
  addEventListener(
    "blur",
    () => {
      seen.blur++
      if (atBlur < 0) atBlur = unread()
    },
    true,
  )
  addEventListener(
    "keydown",
    () => {
      seen.key++
      if (atKey < 0) atKey = unread()
    },
    true,
  )
  setInterval(() => {
    const held = Array.from(
      document.querySelectorAll(".fl-layer .fl-row"),
    ).filter((row) => row.textContent!.includes(WORD)).length
    document.title = `probe focus=${seen.focusAtMount} now=${document.hasFocus()} blur=${seen.blur}@${atBlur} key=${seen.key}@${atKey} unread=${unread()} held=${held}`
  }, 250)
}
const mountFrame = frameStart()
const t0 = now()
flushSync(() => root.render(<Shell />))
const sync = now() - t0
const mounted = (async () => {
  const start = await mountFrame
  await task()
  const frame = now() - start
  await ready
  // The layer is created in an effect, which can land after the first frame.
  const late = now() > start + frame + 1 ? await frameWork() : 0
  const wall = now() - t0
  document.documentElement.dataset.mounted = String(
    performance.timeOrigin + now(),
  )
  let last = now()
  let maxGap = 0
  const isUnread = () =>
    hasLayer &&
    document.querySelector(".fl-layer .fl-row:empty") &&
    now() - t0 < 60000
  while (isUnread()) {
    await frameStart()
    maxGap = Math.max(maxGap, now() - last)
    last = now()
  }
  const searchable = now() - t0
  let after = 0
  for (let k = 0; k < 20; k++) after += await frameWork()
  document.documentElement.dataset.ready = "1"
  await frameWork()
  const tasks = longTasks.filter(([start]) => start >= t0 - 1)
  return {
    sync,
    frame,
    late,
    wall,
    after,
    searchable,
    maxGap,
    longest: Math.max(0, ...tasks.map(([, duration]) => duration)),
    longestLater: Math.max(
      0,
      ...tasks.filter(([start]) => start > t0 + wall).map(([, d]) => d),
    ),
    longTasks: tasks.length,
  }
})()

const bench = {
  mounted,
  ops,
  scroll,
  rerender,
  remount,
  waitRow,
  record,
  stopRecording,
  matches: matchRows(n),
  layer: () => layer,
  count: () => rows.length,
}

declare global {
  interface Window {
    __bench: typeof bench
  }
}
window.__bench = bench
