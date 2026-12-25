import { useEffect, useLayoutEffect, useRef, forwardRef } from "react"
import { FixedSizeList, VariableSizeList } from "react-window-1"
import { useTextLayer } from "find-layer/react"
import { render, useRows, t } from "../react"
import { cells, follow, has, on, store } from "../ctx"
import { Cells, Head, template, width } from "../row"
const vary = has("var"), size = (i: number) => 40 + (i % 3) * 16
const starts: number[] = [0]; for (let i = 0; i < 6000; i++) starts.push(starts[i] + size(i))
const RowC = ({ index, style, data }: any) => <div role="row" data-id={data[index].id} className="row" style={{ ...style, width, gridTemplateColumns: template, lineHeight: style.height - 1 + "px" }}><Cells r={data[index]} /></div>
// The docs' recipe: the inner element holds the layer, and is as wide as a row.
const Inner = forwardRef<HTMLDivElement, any>(({ style, ...rest }, ref) => <div ref={ref} style={{ ...style, position: "relative", width }} {...rest} />)
function App() {
  const rows = useRows()
  const listRef = useRef<any>(null), offRef = useRef(null)
  // glue:start
  const scrollRef = useRef<HTMLDivElement>(null), innerRef = useRef<HTMLDivElement>(null)
  const layer = useTextLayer({ scrollRef, containerRef: on ? innerRef : offRef, count: rows.length, ...(vary ? { getRowStart: (i: number) => starts[i], getRowSize: size } : { rowHeight: 40 }), getText: (i) => cells(rows[i]), columns: template, cellPadding: 12, ariaHidden: true })
  useLayoutEffect(() => { if (innerRef.current && !has("el")) { innerRef.current.style.position = "relative"; if (has("fix")) innerRef.current.style.width = width + "px" } })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => listRef.current.scrollToItem(i, "center") })
  const List: any = vary ? VariableSizeList : FixedSizeList
  return <div data-root><List ref={listRef} outerRef={scrollRef} innerRef={innerRef} {...(has("el") ? { innerElementType: Inner } : {})} className="grid" itemData={rows} itemCount={rows.length} itemSize={vary ? size : 40} height={480} width={900}>{RowC}</List></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
