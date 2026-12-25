// One list per page, drawn with or without find-layer, for run.ts to select in.
// ?list=core|tanstack|virtua|react-window|lit|react and ?mode=none|layer|app|wrap,
// with &mouse=1 for mouseSelection and &drag=… for apps that handle the mouse.
import { useEffect, useRef, type CSSProperties } from "react"
import { createRoot } from "react-dom/client"
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from "@tanstack/virtual-core"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Virtualizer as VirtuaVirtualizer } from "virtua"
import { List, type RowComponentProps } from "react-window"
import { LitVirtualizer } from "@lit-labs/virtualizer"
import { grid } from "@lit-labs/virtualizer/layouts/grid.js"
import { html } from "lit"
import { createTextLayer, type TextLayer } from "../../src/core/index.ts"
import { appText } from "../../src/app-text/index.ts"
import { mouseSelection } from "../../src/mouse-selection/index.ts"
import { wrapText } from "../../src/wrap/index.ts"
import { createTanstackTextLayer } from "../../src/adapters/tanstack-virtual.ts"
import { createLitTextLayer } from "../../src/adapters/lit-virtualizer.ts"
import {
  useReactWindowTextLayer,
  useTanstackTextLayer,
  useVirtuaTextLayer,
} from "../../src/react/index.ts"

const params = new URLSearchParams(location.search)
const kind = params.get("list") ?? "core"
const mode = params.get("mode") ?? "none"
const drag = params.get("drag") ?? ""
const COUNT = 1000
const LEFT = [0, 110, 230, 430]
const isWrap = mode === "wrap" || mode === "wrap-none"
const ROW = isWrap ? 60 : 30
const host = document.getElementById("scroller")!
const log: string[] = []

const cells = (i: number) => [
  `ID-${i}`,
  `Acme${i} Corp`,
  `Note about ${i}`,
  `$${i}.00`,
]
const message = (i: number) =>
  `Message ${i} says that the shipment is late and the invoice for it has not been paid by the customer yet`
const getText = (i: number) => (isWrap ? message(i) : cells(i))
const draws = mode === "none" || mode === "app" || mode === "wrap-none"

const selectable = params.has("mouse")
  ? mouseSelection
  : params.has("off")
    ? (false as unknown as undefined)
    : undefined
const options = {
  getText,
  ...(selectable === undefined ? {} : { selectable }),
  ...(mode === "wrap"
    ? { wrap: wrapText, getRowClass: () => "message" }
    : { columns: LEFT, cellPadding: 8 }),
  ...(mode === "app" ? { visibleText: appText({ native: params.has("native") }) } : {}),
}

// Drags an app handles itself, as they're commonly written.
let anchor = -1
let last = -1
const paint = () => {
  for (const el of host.querySelectorAll<HTMLElement>("[data-row]")) {
    const i = Number(el.dataset.row)
    const isIn =
      anchor >= 0 && i >= Math.min(anchor, last) && i <= Math.max(anchor, last)
    el.style.background = isIn ? "rgb(255, 230, 160)" : ""
  }
}
const rowOf = (target: EventTarget | null) => {
  const el = (target as Element | null)?.closest<HTMLElement>("[data-row]")
  return el ? Number(el.dataset.row) : -1
}
if (drag.startsWith("range") || drag === "reorder") {
  const isPointer = drag === "reorder"
  host.addEventListener(isPointer ? "pointerdown" : "mousedown", (event) => {
    if (drag === "range-prevent") event.preventDefault()
    anchor = last = rowOf(event.target)
    paint()
  })
  host.addEventListener(isPointer ? "pointermove" : "mousemove", (event) => {
    if (!(event.buttons & 1) || anchor < 0) return
    const row = rowOf(event.target)
    if (row < 0) return
    last = row
    paint()
  })
}
if (drag === "none" || drag === "range") host.style.userSelect = "none"
host.style.setProperty(
  "-webkit-user-select",
  host.style.userSelect || "auto",
)
host.addEventListener("click", (e) => log.push(`click ${rowOf(e.target)}`))
host.addEventListener("dblclick", (e) => log.push(`dblclick ${rowOf(e.target)}`))
host.addEventListener("dragstart", (e) => log.push(`dragstart ${rowOf(e.target)}`))

function fill(el: HTMLElement, i: number) {
  el.className = isWrap ? "row message" : "row"
  el.dataset.row = String(i)
  if (drag === "draggable") el.draggable = true
  if (!draws) el.setAttribute("aria-label", String(getText(i)))
  else if (isWrap) el.textContent = message(i)
  else
    el.append(
      ...cells(i).map((text, c) => {
        const cell = document.createElement("span")
        cell.className = "cell"
        cell.style.left = LEFT[c] + "px"
        cell.textContent = text
        return cell
      }),
    )
  return el
}

function RowView({ i, style }: { i: number; style?: CSSProperties }) {
  return (
    <div
      className={isWrap ? "row message" : "row"}
      data-row={i}
      style={{ height: ROW, ...style }}
    >
      {!draws
        ? null
        : isWrap
          ? message(i)
          : cells(i).map((text, c) => (
              <span key={c} className="cell" style={{ left: LEFT[c] }}>
                {text}
              </span>
            ))}
    </div>
  )
}

const track = document.createElement("div")
track.style.cssText = `position:relative;height:${COUNT * ROW}px`
const sizes = isWrap
  ? { getRowStart: (i: number) => i * ROW, getRowSize: () => ROW }
  : { rowHeight: ROW }
let layer: TextLayer | undefined
let scroller: HTMLElement = host

const frame = () => new Promise((r) => requestAnimationFrame(r))
async function until<T>(read: () => T | null | undefined | false) {
  for (;;) {
    const value = read()
    if (value) return value
    await frame()
  }
}

function drawInto(first: number, end: number, drawn: Map<number, HTMLElement>) {
  for (const [i, el] of drawn)
    if (i < first || i >= end) {
      el.remove()
      drawn.delete(i)
    }
  for (let i = first; i < end; i++) {
    if (drawn.has(i)) continue
    const el = fill(document.createElement("div"), i)
    el.style.cssText = `position:absolute;left:0;right:0;top:${i * ROW}px;height:${ROW}px`
    // Kept in order, so the plain list copies as it reads.
    track.insertBefore(el, drawn.get(i + 1) ?? track.querySelector(".fl-layer"))
    drawn.set(i, el)
  }
}

const drawn = new Map<number, HTMLElement>()
if (kind === "core") {
  host.append(track)
  const render = () => {
    const first = Math.max(0, Math.floor(host.scrollTop / ROW) - 4)
    const end = Math.ceil((host.scrollTop + host.clientHeight) / ROW) + 4
    drawInto(first, Math.min(COUNT, end), drawn)
  }
  render()
  host.addEventListener("scroll", render, { passive: true })
  if (draws && mode !== "app") layer = undefined
  else
    layer = createTextLayer({
      container: track,
      scrollElement: host,
      count: COUNT,
      ...sizes,
      ...options,
    })
} else if (kind === "tanstack") {
  host.append(track)
  const v = new Virtualizer({
    count: COUNT,
    getScrollElement: () => host,
    estimateSize: () => ROW,
    overscan: 4,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  })
  const render = () => {
    const items = v.getVirtualItems()
    if (items.length)
      drawInto(items[0].index, items[items.length - 1].index + 1, drawn)
  }
  v._didMount()
  v._willUpdate()
  render()
  if (!(draws && mode !== "app"))
    layer = createTanstackTextLayer(v, {
      container: track,
      ...(isWrap ? {} : { rowHeight: ROW }),
      ...options,
    }).layer
} else if (kind === "lit") {
  const list = new LitVirtualizer<number>()
  list.layout = grid({
    itemSize: { width: `${host.clientWidth}px`, height: `${ROW}px` },
    gap: "0",
    flex: { preserve: "height" },
  })
  list.items = Array.from({ length: COUNT }, (_, i) => i)
  list.renderItem = (i) => html`
    <div class=${isWrap ? "row message" : "row"} data-row=${i} style="height:${ROW}px;width:100%">${
      draws
        ? cells(i).map(
            (text, c) =>
              html`<span class="cell" style="left:${LEFT[c]}px">${text}</span>`,
          )
        : null
    }</div>
  `
  track.append(list)
  host.append(track)
  if (!(draws && mode !== "app"))
    layer = createLitTextLayer(list, {
      container: track,
      scrollElement: host,
      ...sizes,
      ...options,
    }).layer
} else {
  const hasLayer = !(draws && mode !== "app")
  const onLayer = (value: TextLayer | null) => value && (layer = value)
  const Tanstack = () => {
    const scrollRef = useRef(host)
    const containerRef = useRef<HTMLDivElement>(null)
    const v = useVirtualizer({
      count: COUNT,
      getScrollElement: () => scrollRef.current,
      estimateSize: () => ROW,
      overscan: 4,
    })
    return (
      <div
        ref={containerRef}
        style={{ position: "relative", height: v.getTotalSize() }}
      >
        {v.getVirtualItems().map(({ index, start }) => (
          <RowView
            key={index}
            i={index}
            style={{ position: "absolute", left: 0, right: 0, top: start }}
          />
        ))}
        {hasLayer && <TanstackLayer v={v} containerRef={containerRef} />}
      </div>
    )
  }
  const TanstackLayer = ({
    v,
    containerRef,
  }: {
    v: ReturnType<typeof useVirtualizer<HTMLElement, Element>>
    containerRef: { current: HTMLDivElement | null }
  }) => {
    const value = useTanstackTextLayer(v, {
      containerRef,
      ...(isWrap ? {} : { rowHeight: ROW }),
      ...options,
    })
    useEffect(() => void onLayer(value), [value])
    return null
  }
  const Virtua = () => {
    const handleRef = useRef(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const scrollRef = useRef(host)
    return (
      <div ref={containerRef} style={{ position: "relative" }}>
        <VirtuaVirtualizer
          ref={handleRef}
          scrollRef={scrollRef}
          itemSize={ROW}
          data={Array.from({ length: COUNT })}
        >
          {(_, i) => <RowView key={i} i={i} />}
        </VirtuaVirtualizer>
        {hasLayer && (
          <VirtuaLayer refs={{ handleRef, containerRef, scrollRef }} />
        )}
      </div>
    )
  }
  const VirtuaLayer = ({ refs }: { refs: object }) => {
    const value = useVirtuaTextLayer({
      ...(refs as Pick<
        Parameters<typeof useVirtuaTextLayer>[0],
        "handleRef" | "containerRef" | "scrollRef"
      >),
      count: COUNT,
      ...(isWrap ? {} : { rowHeight: ROW }),
      ...options,
    })
    useEffect(() => void onLayer(value), [value])
    return null
  }
  const RwRow = ({ index, style }: RowComponentProps) => (
    <RowView i={index} style={style} />
  )
  const ReactWindow = () => {
    const listRef = useRef(null)
    return (
      <>
        <List<object>
          listRef={listRef}
          rowComponent={RwRow}
          rowCount={COUNT}
          rowHeight={ROW}
          rowProps={{}}
          overscanCount={4}
          style={{ height: "100%" }}
        />
        {hasLayer && <RwLayer listRef={listRef} />}
      </>
    )
  }
  const RwLayer = ({ listRef }: { listRef: { current: null } }) => {
    const value = useReactWindowTextLayer({
      listRef,
      count: COUNT,
      rowHeight: ROW,
      ...options,
    })
    useEffect(() => void onLayer(value), [value])
    return null
  }
  const App =
    kind === "virtua" ? Virtua : kind === "react-window" ? ReactWindow : Tanstack
  createRoot(host).render(<App />)
  await until(() => host.querySelector("[data-row]"))
  if (hasLayer) await until(() => layer)
  if (kind === "react-window")
    scroller = host.firstElementChild as HTMLElement
}

await new Promise((r) => setTimeout(r, 250))
Object.assign(window, {
  bench: {
    ROW,
    log,
    layer,
    scroller,
    range: () => [Math.min(anchor, last), Math.max(anchor, last)],
  },
  ready: true,
})
