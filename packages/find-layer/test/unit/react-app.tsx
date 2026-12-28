import React, {
  StrictMode,
  Suspense,
  use,
  useEffect,
  useRef,
  useState,
} from "react"
import { createRoot, hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { useVirtualizer } from "@tanstack/react-virtual"
import {
  List,
  type ListImperativeAPI,
  type RowComponentProps,
} from "react-window"
import {
  useReactWindowTextLayer,
  useTanstackTextLayer,
  useTextLayer,
} from "../../src/react/index.ts"
import { appText } from "../../src/app-text/index.ts"

const ROW = 20

function App() {
  const [rows, setRows] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setRows(
          Array.from({ length: 5000 }, (_, i) => ({
            id: `ID-${i}`,
            name: `name${i}`,
          })),
        ),
      50,
    )
    return () => clearTimeout(timer)
  }, [])
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 5,
  })
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef: innerRef,
    getText: (i) =>
      location.search === "?grouped" && !i
        ? "Group header"
        : rows[i]
          ? [rows[i].id, rows[i].name]
          : "",
    rowHeight: ROW,
    columns: [0, 120],
  })
  window.app = { layer, rows: rows.length }
  return (
    <div
      ref={scrollRef}
      id="scroller"
      style={{
        height: 300,
        width: 400,
        overflow: "auto",
        font: "14px/1 monospace",
        color: "#000",
      }}
    >
      <div
        ref={innerRef}
        style={{ height: virtualizer.getTotalSize(), position: "relative" }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: ROW,
              transform: `translateY(${item.start}px)`,
              background: item.index % 2 ? "rgb(200, 220, 255)" : "#fff",
            }}
          />
        ))}
      </div>
    </div>
  )
}

function Row({ ariaAttributes, style }: RowComponentProps) {
  return <div {...ariaAttributes} style={style} />
}

function VariableLists() {
  const [rows, setRows] = useState(() =>
    Array.from(
      { length: location.search === "?shrink" ? 1000 : 0 },
      (_, i) => ({
        name: String(i),
        start: Math.floor(i / 2) * 64 + (i % 2) * 24,
        size: i % 2 ? 40 : 24,
      }),
    ),
  )
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<ListImperativeAPI>(null)
  const count = rows.length
  const getText = (i: number) => rows[i].name
  const rowHeight = (i: number) => rows[i].size
  const last = rows[count - 1]
  useTextLayer({
    containerRef,
    scrollRef,
    count,
    getText,
    getRowStart: (i) => rows[i].start,
    getRowSize: rowHeight,
  })
  const windowLayer = useReactWindowTextLayer({
    listRef,
    count,
    getText,
    rowHeight,
  })
  React.useLayoutEffect(() => {
    windowLayer?.measure()
    if (count === 3) window.dispatchEvent(new Event("resize"))
  }, [windowLayer, count])

  return (
    <>
      <button
        onClick={() =>
          setRows([
            ...rows,
            count === 0
              ? { name: "first", start: 0, size: 24 }
              : { name: "second", start: 24, size: 40 },
          ])
        }
      >
        Append
      </button>
      <button onClick={() => setTimeout(() => setRows(rows.slice(0, 3)), 0)}>
        Shrink
      </button>
      <div
        className="results"
        ref={scrollRef}
        style={{ maxHeight: 200, overflow: "auto" }}
      >
        <div
          ref={containerRef}
          style={{
            position: "relative",
            height: last ? last.start + last.size : 0,
          }}
        />
      </div>
      <List
        listRef={listRef}
        className="results"
        rowComponent={Row}
        rowProps={{}}
        rowCount={count}
        rowHeight={rowHeight}
        style={{ height: 100 }}
      />
    </>
  )
}

function DelayedList() {
  const containerRef = useRef<HTMLDivElement>(null)
  useTextLayer({
    containerRef,
    scrollRef: "window",
    count: 1,
    getText: () => "ready",
  })
  useEffect(() => {
    const { dataset } = document.body
    dataset.commits = String(Number(dataset.commits ?? 0) + 1)
  })
  return <Results containerRef={containerRef} />
}

function Results({
  containerRef,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>
}) {
  const [key, setKey] = useState(0)
  return (
    <>
      {!!key && (
        <section key={key}>
          <div ref={containerRef} />
        </section>
      )}
      <button onClick={() => setKey(key + 1)}>
        {key ? "Replace list" : "Mount list"}
      </button>
    </>
  )
}

function OwnTextList({ step }: { step: number }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: 1000,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
  })
  const cellsOf = (i: number) => [
    `Name ${i}${step ? " edited" : ""}`,
    `${i} items${step ? ` in ${step}` : ""}`,
  ]
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    getText: cellsOf,
    rowHeight: ROW,
    visibleText: appText(),
  })
  useEffect(() => {
    if (step) for (let i = 0; i < 1000; i++) layer?.update(i)
  }, [layer, step])
  return (
    <div ref={scrollRef} style={{ height: 200, overflow: "auto" }}>
      <div
        ref={containerRef}
        style={{ position: "relative", height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, start }) => (
          <div
            key={index}
            className="own-row"
            style={{ position: "absolute", top: start }}
          >
            <span>{step ? <b>{cellsOf(index)[0]}</b> : cellsOf(index)[0]}</span>
            <span>
              {index} items{step > 0 && <> in {step}</>}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function OwnText() {
  const [step, setStep] = useState(0)
  return (
    <StrictMode>
      <button onClick={() => setStep((step + 1) % 4)}>Next</button>
      {step < 3 && <OwnTextList step={step} />}
    </StrictMode>
  )
}

const TEXTS = ["a", "b", "", "a"]

function CellLayer({
  containerRef,
  text,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>
  text: string
}) {
  useTextLayer({
    containerRef,
    scrollRef: containerRef,
    count: 1,
    getText: () => [text, text, `${text} items`],
    rowHeight: ROW,
    visibleText: appText(),
  })
  return null
}

function ChangingCells() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [layerKey, setLayerKey] = useState(0)
  const text = TEXTS[step]
  return (
    <StrictMode>
      <button onClick={() => setStep(step + 1)}>Change text</button>
      <button onClick={() => setLayerKey(layerKey + 1)}>Replace layer</button>
      <button
        onClick={() => {
          setStep(step + 1)
          setLayerKey(layerKey + 1)
        }}
      >
        Change both
      </button>
      <button onClick={() => setLayerKey(-1)}>Remove layer</button>
      <div
        ref={containerRef}
        style={{ position: "relative", height: 100, overflow: "auto" }}
      >
        <div className="own-row">
          <span>{text}</span>
          <span>{text && <b>{text}</b>}</span>
          <span>{text} items</span>
        </div>
      </div>
      {layerKey >= 0 && (
        <CellLayer key={layerKey} containerRef={containerRef} text={text} />
      )}
    </StrictMode>
  )
}

let isServer = false
let loadRows = () => {}
const rowsLoaded = new Promise<void>((resolve) => (loadRows = resolve))

function LateRows() {
  if (!isServer) use(rowsLoaded)
  const [clicks, setClicks] = useState(0)
  return Array.from({ length: 5 }, (_, i) => (
    <div
      key={i}
      className="own-row"
      style={{ position: "absolute", top: i * ROW }}
      onClick={() => setClicks(clicks + 1)}
    >
      <span>{`Name ${i}`}</span>
      <span>
        {i} items, {clicks} clicks
      </span>
    </div>
  ))
}

function RowsAndLayer({ children }: { children: React.ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null)
  useTextLayer({
    containerRef,
    scrollRef: containerRef,
    count: 5,
    getText: (i) => [`Name ${i}`, `${i} items, 0 clicks`],
    rowHeight: ROW,
    visibleText:
      location.search === "?hydrate-late-plain" ? undefined : appText(),
  })
  return (
    <div
      ref={containerRef}
      style={{ position: "relative", height: 100, overflow: "auto" }}
    >
      {children}
    </div>
  )
}

function LateHydration() {
  return location.search === "?hydrate-together" ? (
    <Suspense>
      <RowsAndLayer>
        <LateRows />
      </RowsAndLayer>
    </Suspense>
  ) : (
    <RowsAndLayer>
      <Suspense>
        <LateRows />
      </Suspense>
    </RowsAndLayer>
  )
}

const host = document.getElementById("root")!
const root =
  location.search === "?shadow" ? host.attachShadow({ mode: "open" }) : host
const Page =
  location.search === "?variable" || location.search === "?shrink"
    ? VariableLists
    : location.search === "?own-text"
      ? OwnText
      : location.search === "?changing-cells"
        ? ChangingCells
        : location.search && location.search !== "?grouped"
          ? DelayedList
          : App
if (location.search.startsWith("?hydrate")) {
  isServer = true
  host.innerHTML = renderToString(<LateHydration />)
  isServer = false
  const errors: string[] = []
  window.hydration = { errors, loadRows }
  hydrateRoot(host, <LateHydration />, {
    onRecoverableError: (error) => errors.push(String(error)),
  })
} else createRoot(root).render(<Page />)
