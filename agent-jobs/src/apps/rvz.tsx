import { useEffect, useLayoutEffect, useRef } from "react"
import { Table, Column, defaultTableRowRenderer, defaultTableHeaderRenderer } from "react-virtualized"
import "react-virtualized/styles.css"
import { useTextLayer } from "find-layer/react"
import { render, useRows, T, label, t } from "../react"
import { cells, cols, follow, has, labelOf, on, statusClass, store } from "../ctx"
const vary = has("var"), size = (i: number) => vary ? 40 + (i % 3) * 16 : 40
const used = cols.slice(0, 6)
function App() {
  const rows = useRows()
  const root = useRef<HTMLDivElement>(null), tableRef = useRef<any>(null), offRef = useRef(null)
  // glue:start
  const scrollRef = useRef<HTMLElement>(null), innerRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => { scrollRef.current = root.current!.querySelector(".ReactVirtualized__Grid"); innerRef.current = root.current!.querySelector(".ReactVirtualized__Grid__innerScrollContainer") })
  // Table cells are flex items with a 10px right margin, so the edges come from the drawn header.
  const edges = used.map((_, i) => used.slice(0, i).reduce((a, c) => a + c.width + 10, 10))
  const layer = useTextLayer({ scrollRef: scrollRef as any, containerRef: on ? (innerRef as any) : offRef, count: rows.length, ...(vary ? { getRowStart: (i: number) => Math.floor(i / 3) * 168 + [0, 40, 96][i % 3], getRowSize: size } : { rowHeight: 40 }), getText: (i) => cells(rows[i]).slice(0, 6), columns: edges, cellPadding: 10, ariaHidden: true })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.scrollTo = (i: number) => tableRef.current.scrollToRow(i) })
  return <div data-root ref={root}><Table ref={tableRef} width={900} height={480} headerHeight={36} {...(has("est") ? { estimatedRowSize: 40 } : {})} rowHeight={({ index }) => size(index)} rowCount={rows.length} rowGetter={({ index }) => rows[index]}
    rowRenderer={(p) => { const el: any = defaultTableRowRenderer(p); return <div {...el.props} key={p.key} data-id={(p.rowData as any).id} /> }}>
    {used.map((c) => <Column key={c.key} dataKey={c.key} label={c.label} width={c.width} headerRenderer={defaultTableHeaderRenderer} cellDataGetter={() => ""} defaultSortDirection="ASC" flexGrow={0} style={{}} flexShrink={0} className={c.right ? "right" : ""} cellRenderer={({ rowData }) => { const s = labelOf(rowData, c.key); return <span {...label(s)} className={c.key === "status" ? statusClass(rowData) : ""}><T>{s}</T></span> }} />)}
  </Table></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
