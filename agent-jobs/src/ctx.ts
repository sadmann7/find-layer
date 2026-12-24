import { appText } from "find-layer/app-text"
import { mouseSelection } from "find-layer/mouse-selection"
import { COLS, makeRow, message, type Row } from "./data"
export const q = new URLSearchParams(location.search)
export const has = (k: string) => q.has(k)
export const mode = q.get("mode") ?? "bare" // bare | layer | ghost | app
export const keep = mode === "app"
export const on = mode !== "bare"
const n = Number(q.get("n") ?? 5000)
export const cols = has("wide") ? [...COLS, ...Array.from({ length: 30 }, (_, i) => ({ key: "x" + i, label: "X" + i, width: 100 }))] : COLS
export const labelOf = (r: Row, key: string) => r[key] ?? (key[0] === "x" ? `${key}-${r.id.slice(-3)}` : "")
export const cells = (r: Row) => cols.map((c) => labelOf(r, c.key))
export type Change = { kind: "init" | "sort" | "filter" | "edit" | "append"; index?: number; count?: number }
let all = Array.from({ length: n }, (_, i) => makeRow(i, has("rtl")))
let filtered = false
const subs = new Set<() => void>()
export const store = { rows: all, change: { kind: "init" } as Change, version: 0 }
export const messages = Array.from({ length: 2500 }, (_, i) => message(i))
export const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
function set(rows: Row[], change: Change) { store.rows = rows; store.change = change; store.version++; for (const f of subs) f() }
export const statusClass = (r: Row) => "st-" + r.status
const byId = (id: string, f: () => void) => document.getElementById(id)!.addEventListener("click", f)
byId("sort", () => { all = all.slice().reverse(); set(all, { kind: "sort" }) })
byId("filter", () => { filtered = !filtered; set(filtered ? all.filter((_, i) => i % 2 === 0) : all, { kind: "filter" }) })
byId("edit", () => { const i = 2700; all = store.rows.slice(); all[i] = { ...all[i], customer: "Zebrafish Edit" }; set(all, { kind: "edit", index: i }) })
byId("append", () => { const from = all.length; all = all.concat(Array.from({ length: 50 }, (_, i) => makeRow(from + i))); all[from + 40] = { ...all[from + 40], customer: "Zebrafish New" }; set(all, { kind: "append", count: 50 }) })
export const t = ((window as any).__t = { mode, store, layers: [] as any[], cells, rowSel: "[data-id]", idOf: "data-id", scrollTo: (_: number) => {}, ready: false, problems: [] as string[], messages: /chat|virtuoso|virtua$/.test(q.get("app") + (has("chat") ? "chat" : "")) ? messages : undefined } as any)
document.body.classList.add(mode)
for (const k of ["dark", "win", "labels", "clip"]) if (has(k)) document.body.classList.add(k)
if (has("rtl")) document.getElementById("app")!.dir = "rtl"
/** Tells a layer what the store did, as the docs say. */
export function follow(layer: any) { const c = store.change; if (c.kind === "edit") layer.update(c.index); else if (c.kind === "append") layer.setCount(store.rows.length); else if (c.kind !== "init") layer.reset(store.rows.length) }

/** The one option that keeps the app's own text. */
export const look = (cells?: string) => ({ ...(keep ? { visibleText: appText({ cells }) } : {}), ...(has("mouse") ? { selectable: mouseSelection } : {}) })
