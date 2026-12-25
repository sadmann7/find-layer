import { useEffect, useLayoutEffect, useRef } from "react"
import { List, type ListImperativeAPI } from "react-window"
import { useReactWindowTextLayer } from "find-layer/react"
import { render, useRows, t } from "../react"
import { cells, follow, has, on, store } from "../ctx"
import { Cells, template, width } from "../row"
const vary = has("var"), rowHeight = vary ? (i: number) => 40 + (i % 3) * 16 : 40
function RowC({ index, style, rows }: any) { return <div role="row" data-id={rows[index].id} className="row" style={{ ...style, width, gridTemplateColumns: template, lineHeight: parseFloat(style.height) - 1 + "px" }}><Cells r={rows[index]} /></div> }
function App() {
  const rows = useRows()
  const listRef = useRef<ListImperativeAPI>(null), offRef = useRef(null)
  // glue:start
  const layer = useReactWindowTextLayer({ listRef: on ? listRef : offRef, count: rows.length, rowHeight, getText: (i) => cells(rows[i]), columns: template, cellPadding: 12, ariaHidden: true })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer && has("fix")) { layer.element.style.width = width + "px"; layer.element.style.right = "auto" } }, [layer])
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => listRef.current!.scrollToRow({ index: i, align: "center" }) })
  return <div data-root><List listRef={listRef} className="grid" rowComponent={RowC} rowProps={{ rows } as any} rowCount={rows.length} rowHeight={rowHeight as any} style={{ height: 480 }} /></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
