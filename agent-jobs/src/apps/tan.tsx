import { useEffect, useLayoutEffect, useMemo, useRef } from "react"
import { useReactTable, getCoreRowModel, flexRender } from "@tanstack/react-table"
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"
import { render, useRows, T, label, t } from "../react"
import { look, cells, cols, follow, has, labelOf, on, statusClass, store } from "../ctx"
import type { Row } from "../data"
const pin = has("pin"), win = has("win"), wide = has("wide"), group = has("group"), vary = has("var")
type Item = Row | { header: string }
function App() {
  const rows = useRows()
  const items = useMemo<Item[]>(() => group ? rows.flatMap((r, i) => i % 10 ? [r] : [{ header: `Batch ${i / 10}` }, r]) : rows, [rows])
  const scrollRef = useRef<HTMLDivElement>(null), trackRef = useRef<HTMLDivElement>(null), headRef = useRef<HTMLDivElement>(null)
  const columns = useMemo(() => cols.map((c) => ({ id: c.key, accessorFn: (r: any) => labelOf(r, c.key), header: c.label, size: c.width })), [])
  const table = useReactTable({ data: items as Row[], columns, getCoreRowModel: getCoreRowModel() })
  const model = table.getRowModel().rows
  const size = (i: number) => "header" in items[i] ? 32 : vary ? 40 + (i % 3) * 16 : 40
  const opts = { count: items.length, estimateSize: size, overscan: 6 }
  const v: any = win ? useWindowVirtualizer({ ...opts, scrollMargin: trackRef.current?.offsetTop ?? 92 }) : useVirtualizer({ ...opts, getScrollElement: () => scrollRef.current })
  const h = useVirtualizer({ horizontal: true, count: cols.length, estimateSize: (i) => cols[i].width, getScrollElement: () => scrollRef.current, overscan: 1, enabled: wide })
  const template = cols.map((c) => c.width + "px").join(" ")
  const width = cols.reduce((a, c) => a + c.width, 0)
  // glue:start
  const offRef = useRef(null)
  const layer = useTanstackTextLayer(v, {
    containerRef: on ? trackRef : offRef,
    getText: (i) => { const r = items[i]; return "header" in r ? [r.header, ...cols.slice(1).map(() => "")] : cells(r) },
    rowHeight: vary || group ? undefined : 40,
    columns: template,
    cellPadding: 12,
    ariaHidden: true, ...look(),
  })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => v.scrollToIndex(i, { align: "center" }) })
  const shownCols = wide ? h.getVirtualItems().map((x) => x.index) : cols.map((_, i) => i)
  return (
    <div className="grid" ref={scrollRef} role="grid" data-root>
      <div className="head" ref={headRef} style={{ gridTemplateColumns: template, width }}>{shownCols.map((i) => <div key={i} style={{ gridColumn: i + 1 }} className={"cell " + (cols[i].right ? "right " : "") + (pin && !i ? "pin" : "")}>{flexRender(table.getAllColumns()[i].columnDef.header, {} as any)}</div>)}</div>
      <div ref={trackRef} style={{ position: "relative", height: v.getTotalSize(), width }}>
        {v.getVirtualItems().map((item: any) => {
          const r = items[item.index]
          const style = { position: "absolute", top: 0, insetInlineStart: 0, width, height: item.size, lineHeight: item.size - 1 + "px", transform: `translateY(${item.start - (win ? v.options.scrollMargin : 0)}px)`, gridTemplateColumns: template } as const
          if ("header" in r) return <div key={r.header} data-id={r.header} role="row" className="row group" style={{ ...style, display: "block" }}><T>{r.header}</T></div>
          const got = model[item.index].getAllCells()
          return <div key={r.id} data-id={r.id} role="row" className={"row" + (item.index % 2 ? " even" : "")} style={style}>{shownCols.map((i) => { const text = String(got[i].getValue()); return <div key={i} role="gridcell" {...label(text)} style={{ gridColumn: i + 1 }} className={"cell " + (cols[i].right ? "right " : "") + (cols[i].key === "status" ? statusClass(r) : "") + (pin && !i ? " pin" : "")}><T>{text}</T></div> })}</div>
        })}
      </div>
    </div>
  )
}
export const mount = (el: HTMLElement) => render(el, <App />)
