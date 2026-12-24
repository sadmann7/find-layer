import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { DataGridPro, useGridApiRef } from "@mui/x-data-grid-pro"
import { DataGrid } from "@mui/x-data-grid"
import { ThemeProvider, createTheme } from "@mui/material/styles"
import { useTextLayer } from "find-layer/react"
import { render, useRows, T, t } from "../react"
import { look, cells, cols, follow, has, labelOf, mode, on, statusClass, store } from "../ctx"
const pro = !has("community"), vary = has("var"), pin = has("pin")
const theme = createTheme({ palette: { mode: has("dark") ? "dark" : "light" }, direction: has("rtl") ? "rtl" : "ltr" })
const Grid: any = pro ? DataGridPro : DataGrid
const size = (i: number) => vary ? 40 + (i % 3) * 16 : 52
function App() {
  const all = useRows()
  const rows = pro ? all : all
  const root = useRef<HTMLDivElement>(null), apiRef = useGridApiRef(), offRef = useRef(null)
  const columns = useMemo(() => cols.map((c) => ({ field: c.key, headerName: c.label, width: c.width, editable: c.key === "customer", ...(c.right ? { align: "right", headerAlign: "right" } : {}), cellClassName: (p: any) => c.key === "status" ? statusClass(p.row) : "", ...(mode === "bare" || mode === "app" ? {} : { renderCell: (p: any) => <T>{labelOf(p.row, c.key)}</T> }) })), [])
  // glue:start
  const scrollRef = useRef<HTMLElement>(null), trackRef = useRef<HTMLElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => { const id = setInterval(() => { const track = root.current!.querySelector<HTMLElement>(".MuiDataGrid-virtualScrollerContent"); const top = track?.querySelector(".MuiDataGrid-topContainer")?.getBoundingClientRect().height; if (!track || !top) return; clearInterval(id); const box = document.createElement("div"); box.style.cssText = `position:absolute;pointer-events:none;top:${top}px;inset-inline-start:0;width:${cols.reduce((a, c) => a + c.width, 0)}px;height:${store.rows.length * (vary ? 56 : 52)}px`; track.append(box); scrollRef.current = root.current!.querySelector(".MuiDataGrid-virtualScroller"); trackRef.current = box; setReady(true) }, 50); return () => clearInterval(id) }, [])
  const layer = useTextLayer({ scrollRef: scrollRef as any, containerRef: on && ready ? (trackRef as any) : offRef, count: pro ? rows.length : Math.min(100, rows.length), ...(vary ? { getRowStart: (i: number) => Math.floor(i / 3) * 168 + [0, 40, 96][i % 3], getRowSize: size } : { rowHeight: 52 }), getText: (i) => cells(rows[i]), columns: cols.map((_, i) => cols.slice(0, i).reduce((a, c) => a + c.width, 0)), cellPadding: 10, ariaHidden: true, ...look(".MuiDataGrid-cell") })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.idOf = "data-id"; t.rowSel = ".MuiDataGrid-row"; t.scrollTo = (i: number) => { const s = root.current!.querySelector(".MuiDataGrid-virtualScroller")!; s.scrollTop = i * 52 - 200 } })
  return <ThemeProvider theme={theme}><div data-root ref={root} style={{ height: 480, width: 900 }}><Grid apiRef={apiRef} rows={rows} columns={columns} {...(pro ? { pagination: false } : { initialState: { pagination: { paginationModel: { pageSize: 100 } } }, pageSizeOptions: [100] })} {...(pin ? { pinnedColumns: { left: ["id"] } } : {})} {...(vary ? { getRowHeight: ({ id }: any) => size(Number(String(id).slice(4))) } : {})} /></div></ThemeProvider>
}
export const mount = (el: HTMLElement) => render(el, <App />)
