import { useEffect, useRef } from "react"
import { Virtualizer, type VirtualizerHandle } from "virtua"
import { useVirtuaTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"
import { render, t } from "../react"
import { messages, mode, on } from "../ctx"
function App() {
  const handleRef = useRef<VirtualizerHandle>(null), scrollRef = useRef<HTMLDivElement>(null), containerRef = useRef<HTMLDivElement>(null), offRef = useRef(null)
  // glue:start
  const layer = useVirtuaTextLayer({ handleRef, scrollRef, containerRef: on ? containerRef : offRef, count: messages.length, wrap: wrapText, getText: (i) => messages[i], getRowClass: () => "bubble mtext" })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => handleRef.current!.scrollToIndex(i, { align: "center" }) })
  return <div data-root><div className="grid" ref={scrollRef}><div ref={containerRef} style={{ position: "relative" }}><Virtualizer ref={handleRef} scrollRef={scrollRef} data={messages} onResize={() => layer?.measure()}>{(m, i) => <div key={i} className="msg" data-id={"m" + i}><div className="bubble"><div className="mtext">{mode === "ghost" ? <span {...({ inert: true } as any)}>{m}</span> : m}</div></div></div>}</Virtualizer></div></div></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
