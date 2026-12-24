import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { DataGrid } from "react-data-grid"
import "react-data-grid/lib/styles.css"
import { useTextLayer } from "find-layer/react"
import { render, useRows, T, t } from "../react"
import { look, cells, cols, follow, has, labelOf, on, statusClass, store } from "../ctx"
const pin = has("pin")
function App() {
  const rows = useRows()
  const grid = useRef<any>(null), offRef = useRef(null)
  const columns = useMemo(() => cols.map((c, i) => ({ key: c.key, name: c.label, width: c.width, frozen: pin && !i, cellClass: (r: any) => (c.right ? "right " : "") + (c.key === "status" ? statusClass(r) : ""), headerCellClass: c.right ? "right" : "", renderCell: ({ row }: any) => <T>{labelOf(row, c.key)}</T> })) as any, [])
  // glue:start
  const scrollRef = useRef<HTMLElement>(null), trackRef = useRef<HTMLElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => { const el = grid.current.element as HTMLElement; const track = document.createElement("div"); track.style.cssText = `position:absolute;pointer-events:none;top:35px;inset-inline-start:0;width:${cols.reduce((a, c) => a + c.width, 0)}px`; el.append(track); scrollRef.current = el; trackRef.current = track; setReady(true); return () => track.remove() }, [])
  useLayoutEffect(() => { if (trackRef.current) trackRef.current.style.height = rows.length * 35 + "px" })
  const layer = useTextLayer({ scrollRef: scrollRef as any, containerRef: on && ready ? (trackRef as any) : offRef, count: rows.length, rowHeight: 35, getText: (i) => cells(rows[i]), columns: cols.map((_, i) => cols.slice(0, i).reduce((a, c) => a + c.width, 0)), cellPadding: 8, ariaHidden: true, ...look("[role=gridcell]") })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.idOf = "data-id"; t.rowSel = ".rdg-row"; t.idFor = (el: HTMLElement) => rows[Number(el.getAttribute("aria-rowindex")) - 2]?.id; t.scrollTo = (i: number) => grid.current.scrollToCell({ rowIdx: i, idx: 0 }) })
  return <div data-root><DataGrid ref={grid} columns={columns} rows={rows} rowKeyGetter={(r: any) => r.id} direction={has("rtl") ? "rtl" : "ltr"} className={has("dark") ? "rdg-dark" : "rdg-light"} style={{ height: 480 }} /></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
