import { chromium, firefox, webkit } from "playwright"
import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import http from "node:http"
import { PNG } from "pngjs"
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const root = path.resolve(import.meta.dirname, "..")
export const x = (...a) => execFileSync("python3", [path.join(import.meta.dirname, "xkeys.py"), process.env.DISPLAY, ...a]).toString().trim()
export function screen(file) { execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "x11grab", "-video_size", "1400x1000", "-i", process.env.DISPLAY, "-frames:v", "1", file]); return file }
export async function xvfb() { if (process.env.CI) return; const n = 140 + (process.pid % 50); const p = spawn("Xvfb", [":" + n, "-screen", "0", "1400x1000x24", "-nolisten", "tcp"], { stdio: "ignore" }); process.env.DISPLAY = ":" + n; process.on("exit", () => p.kill()); await sleep(800) }
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }
export function serve(dir = path.join(root, "dist")) { return new Promise((ok) => { const s = http.createServer((q, r) => { let f = path.join(dir, new URL(q.url, "http://x").pathname); if (f.endsWith("/")) f += "index.html"; if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(r) }); s.listen(0, "127.0.0.1", () => ok({ close: () => s.close(), base: `http://127.0.0.1:${s.address().port}/` })) }) }
export async function start(channel) { const [name, ch] = channel.split(":"); const b = await ({ chromium, firefox, webkit })[name].launch({ headless: false, channel: ch, args: name !== "chromium" ? [] : ["--window-position=0,0", "--window-size=1400,1000"] }); return { name, b, version: b.version() } }
export async function open(br, url) {
  const c = await br.b.newContext({ viewport: br.name === "webkit" ? { width: 1000, height: 620 } : process.env.NARROW ? { width: 411, height: 780 } : null, ...(process.env.MOBILE ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 } : {}) }); const page = await c.newPage(); const problems = []
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message.slice(0, 300)))
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/scroll-linked|favicon|MUI X: (Missing|Invalid) license|license/i.test(m.text())) problems.push(m.type() + ": " + m.text().slice(0, 300)) })
  await page.goto(url); await page.waitForFunction(() => window.__t?.ready, null, { timeout: 20000 }); await sleep(300); x("move:700,985", ...(br.name === "firefox" ? ["click:1100,870"] : []), "sleep:100")
  return { name: br.name, page, problems, close: () => c.close() }
}
const isCur = { chromium: (r, g, b) => r > 240 && g > 135 && g < 165 && b > 30 && b < 75, firefox: (r, g, b) => r < 90 && g > 190 && b > 90 && b < 150 }
/** The current match's box in CSS px, the app row under it and the text under it. */
export async function current(s, query) {
  const png = PNG.sync.read(await s.page.screenshot())
  let l = 1e9, t = 1e9, r = -1, b = -1, n = 0
  for (let y = 0; y < png.height; y++) for (let i = 0; i < png.width; i++) { const k = (y * png.width + i) * 4; if (isCur[s.name](png.data[k], png.data[k + 1], png.data[k + 2])) { n++; if (i < l) l = i; if (i > r) r = i; if (y < t) t = y; if (y > b) b = y } }
  return s.page.evaluate(({ box, query, W }) => {
    const z = CSS.supports("-moz-appearance", "none") ? W / innerWidth : devicePixelRatio; const T = window.__t; if (box) for (const k in box) box[k] /= z
    const vis = [], out = { box, hits: [] }
    const idOf = (e) => T.idFor?.(e) ?? e.getAttribute(T.idOf)
    const textsIn = (r) => [...r.childNodes].flatMap((x) => x.nodeType === 3 ? [x] : x.nodeType === 1 ? textsIn(x.shadowRoot ?? x) : []), up = (x, sel) => { for (let el = x.parentElement ?? x.getRootNode().host; el; el = el.getRootNode().host) { const f = el.closest(sel); if (f) return f } return null }; const range = document.createRange()
    const rows = [...document.querySelectorAll(T.rowSel)].map((e) => ({ id: idOf(e), q: e.getBoundingClientRect() }))
    const root = (document.querySelector("[data-root]") ?? document.getElementById("app")).getBoundingClientRect()
    for (const node of textsIn(document.getElementById("app"))) { const d = node.data.toLowerCase(); for (let at = d.indexOf(query); at >= 0; at = d.indexOf(query, at + 1)) { range.setStart(node, at); range.setEnd(node, at + query.length); const c = range.getClientRects()[0]; if (!c?.width || c.bottom < root.top || c.top > root.bottom) continue; const p = node.parentElement; out.hits.push({ l: c.left, r: c.right, t: c.top, b: c.bottom, layer: !!up(node, ".fl-layer"), inert: !!p.closest("[inert]"), color: getComputedStyle(p).color }) } }
    if (box) { const cy = (box.t + box.b) / 2, cx = (box.l + box.r) / 2; out.id = rows.find((o) => cy >= o.q.top && cy < o.q.bottom)?.id
      const on = (h) => cx >= h.l - 2 && cx <= h.r + 2 && cy >= h.t - 3 && cy <= h.b + 3
      const h = out.hits.find((h) => on(h) && !h.inert); out.on = !!h; if (h) { out.dl = Math.round(box.l - h.l); out.dr = Math.round(box.r - h.r) }
      const own = [...document.querySelectorAll("fl-text:not([inert])")].map((e) => ({ s: e.dataset.text.toLowerCase(), q: e.getBoundingClientRect() })).find((e) => e.s.includes(query) && e.q.width && Math.abs((e.q.top + e.q.bottom) / 2 - cy) < 12)
      if (own) { out.gx = Math.round(own.s.startsWith(query) ? box.l - own.q.left : own.s.endsWith(query) ? box.r - own.q.right : NaN); out.gy = Math.round((box.t + box.b - own.q.top - own.q.bottom) / 2) }
      const g = !own && out.hits.find((g) => g.inert && Math.abs((g.t + g.b) / 2 - cy) < 12); if (g) { out.gx = Math.round(box.l - g.l); out.gy = Math.round((box.t + box.b - g.t - g.b) / 2) }
      const win = document.body.classList.contains("win"); out.inRoot = (win || (box.l >= root.left - 1 && box.r <= root.right + 1)) && box.t >= root.top - 1 && (box.b <= root.bottom + 1 || document.body.classList.contains("win")) }
    return out
  }, { box: n > 30 ? { l, t, r: r + 1, b: b + 1 } : null, query, W: png.width })
}
export async function settle(s, query, max = 7000) { const end = Date.now() + max; let last = "", st; while (Date.now() < end) { await sleep(220); st = await current(s, query); const k = JSON.stringify([st.box, st.id]); if (k === last && (st.box || Date.now() > end - max + 2500)) return st; last = k } return { ...st, unsettled: true } }
export function bar(name, file) { const f = screen(file.replace(/\.png$/, ".full.png")); const c = name === "firefox" ? "96:30:796:863" : "360:60:990:78"; execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", f, "-vf", "crop=" + c, file]); return file }
export function diff(a, b, limit = 60) { const p = PNG.sync.read(fs.readFileSync(a)), q = PNG.sync.read(fs.readFileSync(b)); if (p.width !== q.width || p.height !== q.height) return -1; let d = 0; for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) > limit) d++; return d }
