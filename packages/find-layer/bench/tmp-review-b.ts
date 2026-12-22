import { firefox } from "playwright"
import path from "node:path"
import { serve } from "./lib.ts"
const { server, base } = await serve(path.resolve(import.meta.dirname, ".."))
const b = await firefox.launch()
const p = await b.newPage({ viewport: { width: 800, height: 600 } })
p.on("pageerror", (e) => console.log("PAGEERROR", e.message))
for (const mode of ["fixed", "variable", "nested", "all", "eager", "one"]) for (const hash of ["", "#no-until-found"]) {
  await p.goto("about:blank")
  await p.goto(`${base}test/unit/fixture.html${hash}`)
  await p.waitForFunction(() => (window as any).ready)
  const out = await p.evaluate(async (mode) => {
    const lib = (window as any).lib
    let s = 12345; const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n }
    let id = 0; const single = mode === "nested" || mode === "one"
    const word = () => ["", "ab", "Ann Smith", "שלום", "x"][rnd(5)] + (rnd(2) ? id++ : "")
    const mk = () => (single ? [word()] : [word(), word(), word()])
    let rows = Array.from({ length: 200 }, mk)
    const track = document.getElementById("track")!, scroller = document.getElementById("scroller")!
    track.style.height = "8000px"
    const fixed = mode !== "variable" && mode !== "nested"
    const layer = lib.createTextLayer({ container: track, scrollElement: scroller, count: rows.length, getText: (i: number) => single ? rows[i][0] : rows[i],
      ...(fixed ? { rowHeight: 20 } : { getRowStart: (i: number) => i * 20, getRowSize: () => 20 }), columns: single ? undefined : [0, 120, 240], groupSize: mode === "nested" ? 1 : 10, split: mode === "all" ? "all" : "view", merge: mode === "eager" ? "eager" : undefined, maxSplitRows: 20 })
    const want = () => rows.map((r) => r.map((c) => c + "\x1f").join("\t")).join("\n")
    const got = () => [...layer.element.querySelectorAll(".fl-group:not(.fl-ruler)")].map((e: any) => e.textContent).join("\n")
    const bad: string[] = []; const log: string[] = []
    const copy = () => document.dispatchEvent(new ClipboardEvent("copy", { bubbles: true }))
    const ops: Record<string, () => void> = {
      update() { const i = rnd(rows.length); rows[i] = mk(); layer.update(i) },
      top() { const i = rnd(12); rows[i] = mk(); layer.update(i) },
      insert() { const i = rnd(rows.length + 1), n = 1 + rnd(12); rows.splice(i, 0, ...Array.from({ length: n }, mk)); layer.insert(i, n) },
      insert0() { rows.splice(0, 0, mk()); layer.insert(0, 1) },
      append() { rows.push(mk(), mk()); layer.setCount(rows.length) },
      remove() { const i = rnd(rows.length - 30), n = 1 + rnd(12); rows.splice(i, n); layer.remove(i, n) },
      trim() { if (rows.length > 60) { rows.length -= 3; layer.setCount(rows.length) } },
      reset() { rows = rows.slice().reverse(); layer.reset(rows.length) },
      cols() { layer.setColumns(single ? undefined : [0, 100 + rnd(50), 240]) },
      scroll() { scroller.scrollTop = rnd(4000); layer.sync() },
      select() { layer.select(rnd(rows.length), 0, 0, 3) }, focus() { layer.focusRow(rnd(rows.length)) }, measure() { layer.measure() }, copy,
    }
    const names = Object.keys(ops)
    for (let k = 0; k < 1500 && bad.length < 3; k++) {
      copy(); const did = [names[rnd(names.length)], names[rnd(names.length)]]
      const range = document.createRange()
      for (const d of did) ops[d]()
      await new Promise((r) => { const c = new MessageChannel(); setTimeout(r) })
      if (got() !== want()) { const g = got(), w = want(); let i = 0; while (g[i] === w[i]) i++; bad.push(`${k} ${did} at ${i}: ${JSON.stringify(g.slice(i - 10, i + 15))} vs ${JSON.stringify(w.slice(i - 10, i + 15))}`) }
    }
    return bad
  }, mode)
  console.log(mode, hash, out.length ? out : "ok")
}
// ranges and selection
await p.goto(`${base}test/unit/fixture.html`); await p.waitForFunction(() => (window as any).ready)
console.log(await p.evaluate(async () => {
  const lib = (window as any).lib, track = document.getElementById("track")!
  const rows = Array.from({ length: 30 }, (_, i) => [`ID${i}`, "Ann Smith", ""])
  const layer = lib.createTextLayer({ container: track, scrollElement: document.getElementById("scroller"), count: 30, getText: (i: number) => rows[i], rowHeight: 20, columns: [0, 120, 240] })
  const rs: any[] = []
  const g = layer.element.querySelector(".fl-group:not(.fl-ruler)")
  for (const n of g.childNodes) if (n.nodeType === 3) for (let a = 0; a <= n.length; a++) for (let e = a; e <= n.length; e++) { const r = document.createRange(); r.setStart(n, a); r.setEnd(n, e); rs.push([r, r.toString(), a, e]) }
  document.dispatchEvent(new ClipboardEvent("copy")); await new Promise((r) => setTimeout(r))
  let changed = new Map<string, number>(); for (const [r, t] of rs) if (r.toString() !== t) { const k = JSON.stringify([t, r.toString()]); changed.set(k, (changed.get(k) ?? 0) + 1) }
  return { total: rs.length, changed: [...changed].slice(0, 25), kinds: changed.size, visible: rs.filter(([r, t]) => r.toString().replaceAll("\x1f", "") !== t.replaceAll("\x1f", "")).length }
}))
// cost
for (const [cells, ranges] of [[3, 0], [3, 20000], [20, 0], [20, 20000], [100, 20000]]) {
  await p.goto(`${base}test/unit/fixture.html`); await p.waitForFunction(() => (window as any).ready)
  console.log(cells, "cells", ranges, "ranges:", await p.evaluate(async ([cells, ranges]) => {
    const lib = (window as any).lib, track = document.getElementById("track")!
    const row = Array.from({ length: cells }, (_, c) => "c" + c)
    const layer = lib.createTextLayer({ container: track, scrollElement: document.getElementById("scroller"), count: 5000, getText: () => row, rowHeight: 20 })
    const gs = layer.element.querySelectorAll(".fl-group:not(.fl-ruler)"), keep: any[] = [];
    for (let i = 0; i < ranges; i++) { const n = gs[i % gs.length].firstChild, r = document.createRange(), o = (i * 7) % Math.max(1, n.length - 2); r.setStart(n, o); r.setEnd(n, o + Math.min(1,n.length)); keep.push(r) }
    ;(window as any).keep = keep
    await new Promise((r) => setTimeout(r, 200))
    const t = performance.now(); document.dispatchEvent(new ClipboardEvent("copy")); const c = performance.now() - t
    const t2 = performance.now(); await new Promise((r) => setTimeout(r)); return { copy: c, restore: performance.now() - t2 }
  }, [cells, ranges]))
}
await b.close(); server.close()
