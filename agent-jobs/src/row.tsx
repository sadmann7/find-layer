import { cols, labelOf, statusClass } from "./ctx"
import { T, label } from "./react"
import type { Row } from "./data"
export const template = cols.map((c) => c.width + "px").join(" ")
export const width = cols.reduce((a, c) => a + c.width, 0)
export const Cells = ({ r }: { r: Row }) => <>{cols.map((c) => { const s = labelOf(r, c.key); return <div key={c.key} role="gridcell" {...label(s)} className={"cell " + (c.right ? "right " : "") + (c.key === "status" ? statusClass(r) : "")}><T>{s}</T></div> })}</>
export const Head = () => <div className="head" style={{ gridTemplateColumns: template, width }}>{cols.map((c) => <div key={c.key} className={"cell " + (c.right ? "right" : "")}>{c.label}</div>)}</div>
