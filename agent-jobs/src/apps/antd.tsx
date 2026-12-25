import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Table, ConfigProvider, theme } from "antd"
import { useTextLayer } from "find-layer/react"
import { render, useRows, T, t } from "../react"
import { cells, cols, follow, has, labelOf, on, statusClass, store } from "../ctx"
const pin = has("pin")
function App() {
  const rows = useRows()
  const root = useRef<HTMLDivElement>(null), tbl = useRef<any>(null), offRef = useRef(null)
  const columns = useMemo(() => cols.map((c, i) => ({ dataIndex: c.key, key: c.key, title: c.label, width: c.width, align: c.right ? "right" : undefined, ellipsis: c.key === "note", fixed: pin && !i ? "left" : undefined, className: "", onCell: (r: any) => ({ className: c.key === "status" ? statusClass(r) : "", style: { height: 55 } }), render: (_: any, r: any) => <T>{labelOf(r, c.key)}</T> })) as any, [])
  // glue:start
  const scrollRef = useRef<HTMLElement>(null), trackRef = useRef<HTMLElement>(null)
  const [ready, setReady] = useState(0)
  useEffect(() => { setTimeout(() => { const holder = root.current!.querySelector<HTMLElement>(".ant-table-tbody-virtual-holder"); scrollRef.current = holder; const inner = holder.querySelector<HTMLElement>(".ant-table-tbody-virtual-holder-inner")!; const box = document.createElement("div"); const total = cols.reduce((a, c) => a + c.width, 0)
    if (has("side")) {
      // A box Find can scroll sideways, kept in step with the table's own sideways scroll.
      const side = document.createElement("div"); side.style.cssText = "position:absolute;inset:0;overflow:auto hidden;scrollbar-width:none;pointer-events:none"
      box.style.cssText = `position:relative;width:${total}px;height:100%`; side.append(box)
      const left = () => -parseFloat(inner.style.marginLeft) || 0
      const follow = () => { side.scrollLeft = left() }
      new MutationObserver(follow).observe(inner, { attributes: true, attributeFilter: ["style"] })
      side.addEventListener("scroll", () => { if (Math.abs(side.scrollLeft - left()) > 1) tbl.current.scrollTo({ left: side.scrollLeft }) })
      holder.firstElementChild!.append(side); follow()
    } else { const place = () => { box.style.cssText = `position:absolute;pointer-events:none;top:0;left:${inner.style.marginLeft || 0};width:${total}px;height:${store.rows.length * 55}px` }; place(); new MutationObserver(place).observe(inner, { attributes: true, attributeFilter: ["style"] }); holder.firstElementChild!.append(box) }
    trackRef.current = box; setReady(55) }, 400) }, [])
  const layer = useTextLayer({ scrollRef: scrollRef as any, containerRef: on && ready ? (trackRef as any) : offRef, count: rows.length, rowHeight: ready || 47, getText: (i) => cells(rows[i]), columns: cols.map((_, i) => cols.slice(0, i).reduce((a, c) => a + c.width, 0)), cellPadding: 16, ...(has("fix") ? { groupSize: 1, onReveal: ({ row, groupStart }: any) => tbl.current.scrollTo({ index: row ?? groupStart }) } : {}), ariaHidden: true })
  const seen = useRef(store.version)
  useLayoutEffect(() => { if (layer && seen.current !== store.version) { seen.current = store.version; follow(layer) } })
  // glue:end
  useEffect(() => { if (layer) t.layers = [layer]; t.idOf = "data-row-key"; t.rowSel = ".ant-table-row"; t.scrollTo = (i: number) => tbl.current.scrollTo({ index: i }) })
  return <ConfigProvider direction={has("rtl") ? "rtl" : "ltr"} theme={{ algorithm: has("dark") ? theme.darkAlgorithm : theme.defaultAlgorithm }}><div data-root ref={root}><Table ref={tbl} virtual pagination={false} rowKey="id" scroll={{ x: 1450, y: 420 }} columns={columns} dataSource={rows} /></div></ConfigProvider>
}
export const mount = (el: HTMLElement) => render(el, <App />)
