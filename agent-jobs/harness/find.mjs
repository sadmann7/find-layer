// find.mjs <browser> <out> <scenarios,|all> <app?params>[@mode[@zoom]] ... : the real find bar over each app.
// Expected order comes from the app's own data; expected counts are compared with a fully rendered page's find bar.
import { bar, current, diff, open, serve, settle, sleep, start, x, xvfb } from "./lib.mjs"
import fs from "node:fs"
const [channel, out, which, ...jobs] = process.argv.slice(2); fs.mkdirSync(out + "/bars", { recursive: true })
await xvfb(); const sv = await serve(); const browser = channel.replace(":", "-"), br = await start(channel)
const F = (q) => ["key:ctrl+f", "sleep:250", "key:ctrl+a", "type:" + q]
const refs = {}
async function ref(query, n) {
  const key = `${query}-${n}`; if (refs[key]) return refs[key]
  const files = Array.from({ length: n }, (_, i) => `${out}/bars/ref-${browser}-${key}-${i + 1}.png`)
  if (!files.every((f) => fs.existsSync(f)) || process.env.FRESH || false) {
    const c = await br.b.newContext({ viewport: null }), p = await c.newPage()
    await p.setContent(`<title>Orders</title>` + `<p>${query}</p>`.repeat(n)); await sleep(500)
    x(...F(query)); await sleep(1300)
    for (const [i, f] of files.entries()) { if (i) { x("key:Return"); await sleep(700) } bar(br.name, f) }
    x("key:Escape"); await c.close()
  }
  return (refs[key] = files)
}
const expected = (s, query) => s.page.evaluate((q) => { const T = window.__t; if (/^m\d/.test(document.querySelector(T.rowSel)?.getAttribute("data-id") ?? "")) return window.__msgs.flatMap((m, i) => m.toLowerCase().includes(q) ? ["m" + i] : []); return T.store.rows.slice(0, window.__limit ?? 1e9).flatMap((r) => T.cells(r).some((c) => c.toLowerCase().includes(q)) ? [r.id] : []) }, query)
const click = (s, id) => s.page.evaluate((i) => document.getElementById(i).click(), id)

// Samples where the app's row and the layer's copy of it sit while Find settles.
const traceStart = (s, id) => s.page.evaluate((id) => { const T = window.__t, sc = document.querySelector(".grid") ?? document.querySelector("[data-virtuoso-scroller]") ?? document.querySelector(".ant-table-tbody-virtual-holder") ?? document.querySelector("[data-root]"), out = [], t0 = performance.now(); let last = ""
  const sample = () => { const v = sc.getBoundingClientRect(); const rect = (e) => { if (!e) return; const q = e.getBoundingClientRect(); return [Math.round(q.top - v.top), Math.round(q.height), Math.round(q.left - v.left)] }
    const app = [...document.querySelectorAll(T.rowSel)].find((e) => (T.idFor?.(e) ?? e.getAttribute(T.idOf)) === id)
    const copy = /^m\d/.test(id) ? [...document.querySelectorAll(".fl-layer .fl-block:not([hidden])>.fl-row:not([hidden])")].find((e) => e.textContent.startsWith(id + " ")) : undefined
    const o = { top: Math.round(sc.scrollTop), left: Math.round(sc.scrollLeft), h: sc.scrollHeight, view: Math.round(v.height), app: rect(app), copy: rect(copy), glue: T.glue?.(+id.replace(/\D/g, "")) }
    const k = JSON.stringify(o); if (k !== last) { last = k; out.push({ t: Math.round(performance.now() - t0), ...o }) } }
  sample(); window.__trace = { out, timer: setInterval(sample, 50) } }, id)
const traceStop = (s) => s.page.evaluate(() => { clearInterval(window.__trace.timer); const o = window.__trace.out; return o.length > 40 ? [...o.slice(0, 20), ...o.slice(-20)] : o })
async function walk(s, query, keysFirst, tag, extra = 1) {
  const want = await expected(s, query); if (!want.length) throw new Error("no expected matches"); const R = await ref(query, want.length); const steps = []
  for (let i = 0; i < want.length + extra + 1; i++) {
    const back = i === want.length + extra
    const k = back ? (want.length + extra - 2) % want.length : i % want.length
    await traceStart(s, want[k])
    x(...(i ? [back ? "key:shift+Return" : "key:Return"] : keysFirst)); if (!i) await sleep(500)
    const st = await settle(s, query); const trace = await traceStop(s)
    const f = `${out}/bars/${tag}-${i}.png`; bar(br.name, f)
    const barPx = diff(f, R[k])
    let best = k; if (barPx > 25) { best = R.map((r, j) => [diff(f, r), j]).sort((a, b) => a[0] - b[0])[0]; best = best[0] <= 25 ? best[1] : "?" }
    const ok = st.id === want[k] && st.on && st.inRoot
    steps.push({ want: want[k], got: st.id, ok: !!ok, hl: !!st.box, onWord: st.on, inRoot: st.inRoot, dl: st.dl, dr: st.dr, gx: st.gx, gy: st.gy, bar: best === k ? "ok" : best === "?" ? "OTHER" : `${best + 1}/${want.length}`, dup: st.hits.filter((h) => !h.inert).length, unsettled: st.unsettled, box: ok ? undefined : st.box, trace: ok && !process.env.TRACE ? undefined : trace })
    if (!ok) { await s.page.screenshot({ path: `${out}/${tag}-${i}-FAIL.png` }).catch(() => {}) } else if (i < 2) await s.page.screenshot({ path: `${out}/${tag}-${i}.png` })
  }
  return { n: want.length, pass: steps.every((o) => o.ok), bars: steps.every((o) => o.bar === "ok"), steps }
}
const S = {
  // The app alone: does its own jump show the row?
  async goto(s, tag) { const i = s.page && (await s.page.evaluate(() => { const T = window.__t, i = T.messages ? 2450 : 4900; T.scrollTo(i); return (T.messages ? "m" : "ORD-0") + i })); await sleep(2500); const st = await s.page.evaluate((id) => { const T = window.__t, r = document.querySelector("[data-root]").getBoundingClientRect(); const e = [...document.querySelectorAll(T.rowSel)].find((e) => (T.idFor?.(e) ?? e.getAttribute(T.idOf)) === id)?.getBoundingClientRect(); return e && { top: Math.round(e.top - r.top), bottom: Math.round(e.bottom - r.top), root: Math.round(r.height) } }, i); await s.page.screenshot({ path: `${out}/${tag}.png` }); return { n: 1, pass: !!st && st.top > -5 && st.bottom < st.root + 5, steps: [{ want: i, got: st }] } },
  order: (s, tag) => walk(s, "zebrafish", F("zebrafish"), tag),
  rtl: (s, tag) => walk(s, "quokka", F("quokka"), tag),
  right: (s, tag) => walk(s, "quokka", F("quokka"), tag),
  clipped: (s, tag) => walk(s, "walrus", F("walrus"), tag),
  amount: (s, tag) => walk(s, "7777.70", F("7777.70"), tag),
  drawn: (s, tag) => walk(s, "ord-00003", F("ord-00003"), tag),
  async sort(s, tag) { x(...F("zebrafish")); await settle(s, "zebrafish"); await click(s, "sort"); await sleep(900); x("key:Escape"); await sleep(200); return walk(s, "zebrafish", F("zebrafish"), tag) },
  async filter(s, tag) { x(...F("zebrafish")); await settle(s, "zebrafish"); await click(s, "filter"); await sleep(900); x("key:Escape"); await sleep(200); return walk(s, "zebrafish", F("zebrafish"), tag) },
  async edit(s, tag) { await click(s, "edit"); await sleep(900); return walk(s, "zebrafish", F("zebrafish"), tag) },
  async append(s, tag) { await click(s, "append"); await sleep(900); return walk(s, "zebrafish", F("zebrafish"), tag) },
  // Scroll away by hand between two steps; the next step must go on from the match.
  async scroll(s, tag) { x(...F("zebrafish")); await settle(s, "zebrafish"); await s.page.evaluate(() => window.__t.scrollTo(window.__t.messages ? 2000 : 4000)); await sleep(800); const want = await expected(s, "zebrafish"); await traceStart(s, want[1]); x("key:Return"); await sleep(500); const st = await settle(s, "zebrafish"); const trace = await traceStop(s); await s.page.screenshot({ path: `${out}/${tag}.png` }); return { n: 1, pass: st.id === want[1] && !!st.on, steps: [{ want: want[1], got: st.id, onWord: st.on, inRoot: st.inRoot, box: st.box, trace }] } },
}
const names = which === "all" ? ["order", "right", "clipped", "amount", "drawn", "sort", "filter", "edit", "append", "scroll"] : which.split(",")
for (const job of jobs) {
  const [app, mode = "layer", zoom = "0"] = job.split("@")
  for (const name of names) for (let run = 1; run <= 3; run++) {
    let pass
    const tag0 = `${browser}-${app.replace(/[&=]/g, "-")}-${mode}${zoom === "0" ? "" : "-z" + zoom}-${name}${process.env.TAG ?? ""}`, tag = run > 1 ? `${tag0}-run${run}` : tag0
    let s
    try {
      s = await open(br, `${sv.base}?app=${app}&mode=${mode}`)
      await s.page.evaluate(() => { const T = window.__t; window.__msgs = T.messages; if (T.layers[0] && T.layers[0].count < T.store.rows.length && !T.messages) window.__limit = undefined })
      for (let i = 0; i < Math.abs(+zoom); i++) { x(+zoom > 0 ? "key:ctrl+equal" : "key:ctrl+minus"); await sleep(250) }
      if (+zoom) await sleep(1200)
      const r = await S[name](s, tag); pass = r.pass && r.bars !== false && run === 1
      console.log(JSON.stringify({ browser, app, mode, zoom: +zoom || undefined, name, run, ...r, problems: s.problems.length ? [...new Set(s.problems)].slice(0, 3) : undefined }))
    } catch (e) { console.log(JSON.stringify({ browser, app, mode, name, error: e.message.slice(0, 300) })) }
    x("key:Escape"); if (+zoom) { x("key:ctrl+0"); await sleep(300) }
    await s?.close().catch(() => {})
    if (pass) break
  }
}
await br.b.close(); sv.close(); process.exit()
