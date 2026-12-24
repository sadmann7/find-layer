import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Virtuoso, GroupedVirtuoso, type VirtuosoHandle } from "react-virtuoso"
import { useTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"
import { render, t } from "../react"
import { has, messages, mode, on } from "../ctx"
const group = has("group"), win = has("win")
const Msg = ({ i }: { i: number }) => <div className="msg" data-id={"m" + i}><div className="bubble"><div className="mtext">{mode === "ghost" ? <span {...({ inert: true } as any)}>{messages[i]}</span> : messages[i]}</div></div></div>
function App() {
  const ref = useRef<VirtuosoHandle>(null), offRef = useRef(null)
  // glue:start
  const scrollRef = useRef<HTMLElement>(null), listRef = useRef<HTMLElement>(null)
  const [ready, setReady] = useState(false)
  const sizes = useRef<{ starts: number[]; sizes: number[] }>({ starts: [], sizes: [] })
  const last = group ? messages.length + 249 : messages.length - 1
  const read = () => ref.current?.getState((s) => { const starts: number[] = [], out: number[] = []; let y = 0; for (const r of s.ranges) for (let i = r.startIndex; i <= Math.min(r.endIndex, last); i++) { if (!group) { starts[i] = y; out[i] = r.size } else if (i % 11) { const k = i - Math.floor(i / 11) - 1; starts[k] = y; out[k] = r.size } y += r.size } sizes.current = { starts, sizes: out } })
  useEffect(() => { const id = setInterval(() => { read(); if (!sizes.current.starts.length) return; clearInterval(id); listRef.current = document.querySelector('[data-testid="virtuoso-item-list"]'); setReady(true) }, 50); return () => clearInterval(id) }, [])
  const layer = useTextLayer({ scrollRef: win ? "window" : (scrollRef as any), containerRef: on && ready ? (listRef as any) : offRef, count: messages.length, wrap: wrapText, getText: (i) => messages[i], getRowClass: () => "bubble mtext", getRowStart: (i) => sizes.current.starts[i] ?? 0, getRowSize: (i) => sizes.current.sizes[i] ?? 60, scrollToRow: (i) => ref.current!.scrollToIndex({ index: i, align: "center" }) })
  const onHeight = () => { read(); setTimeout(() => layer?.measure()) }
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => ref.current!.scrollToIndex({ index: i, align: "center" }) })
  const common = { ref, scrollerRef: (e: any) => { scrollRef.current = e }, totalListHeightChanged: onHeight, itemsRendered: undefined, useWindowScroll: win, className: "grid", style: { height: 480 } }
  return <div data-root>{group ? <GroupedVirtuoso {...common} groupCounts={Array.from({ length: 250 }, () => 10)} groupContent={(g) => <div className="group" style={{ height: 32 }}>Day {g}</div>} itemContent={(i) => <Msg i={i} />} /> : <Virtuoso {...common} totalCount={messages.length} itemContent={(i) => <Msg i={i} />} />}</div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
