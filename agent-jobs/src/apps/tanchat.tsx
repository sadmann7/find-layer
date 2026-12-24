import { useEffect, useRef } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"
import { render, t } from "../react"
import { messages, mode, on, q } from "../ctx"
function App() {
  const scrollRef = useRef<HTMLDivElement>(null), trackRef = useRef<HTMLDivElement>(null), offRef = useRef(null)
  const v = useVirtualizer({ count: messages.length, getScrollElement: () => scrollRef.current, estimateSize: () => Number(q.get("est") ?? 80), overscan: 5 })
  // glue:start
  const layer = useTanstackTextLayer(v, { containerRef: on ? trackRef : offRef, wrap: wrapText, getText: (i) => messages[i], getRowClass: () => "bubble mtext" })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => v.scrollToIndex(i, { align: "center" }) })
  return <div data-root><div className="grid" ref={scrollRef}><div ref={trackRef} style={{ position: "relative", height: v.getTotalSize() }}>{v.getVirtualItems().map((x) => <div key={x.key} data-index={x.index} ref={v.measureElement} className="msg" data-id={"m" + x.index} style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${x.start}px)` }}><div className="bubble"><div className="mtext">{mode === "ghost" ? <span {...({ inert: true } as any)}>{messages[x.index]}</span> : mode === "ghost2" ? <span {...({ inert: true } as any)} className="g" data-t={messages[x.index]} /> : messages[x.index]}</div></div></div>)}</div></div></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
