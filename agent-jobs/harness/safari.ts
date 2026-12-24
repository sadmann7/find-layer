// Real Safari find bar over the compatibility apps with appText().
// Usage: node harness/safari.ts <out>
import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const site = path.resolve(import.meta.dirname, "../dist")
const outDir = path.resolve(process.argv[2])
fs.mkdirSync(outDir, { recursive: true })
const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
}

// Long-polls the harness for an expression, evaluates it and posts the result back.
const bridge = `<script>
(async () => {
  const nav = new URLSearchParams(location.search).get("nav") || ""
  for (;;) {
    try {
      const r = await fetch("/__rpc?nav=" + nav, { cache: "no-store" })
      if (r.status !== 200) continue
      const { id, expr } = await r.json()
      let out
      try { out = { value: await (0, eval)(expr) } } catch (e) { out = { error: String(e) } }
      await fetch("/__rpc/" + id, { method: "POST", body: JSON.stringify(out ?? null) })
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
})()
</script>`

let nav = 0
let rpcId = 0
let navStats = { html: 0, polls: 0, lastPollAt: 0 }
const waiting: http.ServerResponse[] = []
const queue: { id: number; expr: string; nav: number }[] = []
const replies = new Map<
  number,
  (out: { value?: unknown; error?: string }) => void
>()

function formatStats() {
  const age = navStats.lastPollAt
    ? `${Date.now() - navStats.lastPollAt} ms ago`
    : "never"
  return `html=${navStats.html}, polls=${navStats.polls} (last ${age})`
}

function deliver() {
  for (const res of waiting) {
    if (res.destroyed || res.writableEnded) continue
    const navOf = (res as http.ServerResponse & { nav?: number }).nav
    if (navOf !== nav) continue
    const i = queue.findIndex((c) => c.nav === nav)
    if (i < 0) return
    const [cmd] = queue.splice(i, 1)
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify(cmd))
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x")
  if (url.pathname === "/__rpc" && req.method === "GET") {
    const reqNav = Number(url.searchParams.get("nav"))
    if (reqNav === nav) {
      navStats.polls++
      navStats.lastPollAt = Date.now()
    }
    Object.assign(res, { nav: reqNav })
    waiting.push(res)
    const timer = setTimeout(() => {
      const i = waiting.indexOf(res)
      if (i >= 0) waiting.splice(i, 1)
      if (!res.writableEnded) res.writeHead(204).end()
    }, 10000)
    res.on("close", () => {
      clearTimeout(timer)
      const i = waiting.indexOf(res)
      if (i >= 0) waiting.splice(i, 1)
    })
    deliver()
    return
  }
  if (url.pathname.startsWith("/__rpc/") && req.method === "POST") {
    let body = ""
    req.on("data", (d) => (body += d))
    req.on("end", () => {
      replies.get(Number(url.pathname.slice(7)))?.(
        JSON.parse(body || "null") ?? {},
      )
      res.writeHead(204).end()
    })
    return
  }
  const file = path.join(site, decodeURIComponent(url.pathname))
  if (
    !file.startsWith(site) ||
    !fs.existsSync(file) ||
    fs.statSync(file).isDirectory()
  ) {
    res.writeHead(404).end()
    return
  }
  if (url.pathname === "/index.html") navStats.html++
  const type = types[path.extname(file)] || "application/octet-stream"
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" })
  if (type === "text/html")
    res.end(fs.readFileSync(file, "utf8").replace("<head>", "<head>" + bridge))
  else fs.createReadStream(file).pipe(res)
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`

// A first search over 100,000 rows can keep the page busy for seconds, so reads wait long.
async function evaluate<T>(expr: string, timeout = 30000): Promise<T> {
  const id = ++rpcId
  const out = await new Promise<{ value?: unknown; error?: string }>(
    (resolve, reject) => {
      const timer = setTimeout(() => {
        replies.delete(id)
        const i = queue.findIndex((c) => c.id === id)
        if (i >= 0) queue.splice(i, 1)
        const polls = waiting.filter(
          (r) => (r as http.ServerResponse & { nav?: number }).nav === nav,
        ).length
        reject(
          new Error(
            `no answer from the page in ${timeout} ms (${polls} polls from it waiting; ${formatStats()}): ${expr}`,
          ),
        )
      }, timeout)
      replies.set(id, (o) => {
        clearTimeout(timer)
        replies.delete(id)
        resolve(o)
      })
      queue.push({ id, expr, nav })
      deliver()
    },
  )
  if (out.error) throw new Error(out.error)
  return out.value as T
}

function osascript(script: string, timeout = 20000) {
  return execFileSync("osascript", ["-e", script], { timeout })
    .toString()
    .trim()
}
const str = (s: string) => '"' + s.replace(/["\\]/g, "\\$&") + '"'

let hasTab = false

function quitSafari() {
  try {
    execFileSync("killall", ["Safari"], { stdio: "ignore" })
  } catch {}
  hasTab = false
  execFileSync("sleep", ["2"])
}

async function waitForWindow() {
  const end = Date.now() + 20000
  let lastError: unknown
  while (Date.now() < end) {
    try {
      const windows = osascript(
        `tell application "System Events"
          if not (exists process "Safari") then return 0
          return count of windows of process "Safari"
        end tell`,
        2000,
      )
      if (Number(windows) > 0) return
      lastError = undefined
    } catch (error) {
      lastError = error
    }
    await sleep(250)
  }
  throw new Error(
    `Safari didn't open a window in 20 s (${lastError ?? "no windows"})`,
  )
}

async function sizeWindow() {
  let lastError: unknown
  for (let tries = 0; tries < 5; tries++) {
    try {
      osascript(
        `tell application "System Events" to tell process "Safari"
        set position of front window to {0, 25}
        set size of front window to {1400, 1000}
      end tell`,
        2000,
      )
      return
    } catch (error) {
      lastError = error
      await sleep(250)
    }
  }
  console.log("couldn't size the window:", String(lastError).split("\n")[0])
}


async function open(url: string) {
  nav++
  navStats = { html: 0, polls: 0, lastPollAt: 0 }
  if (hasTab) keys(["key:Escape", "sleep:200", "key:ctrl+w", "sleep:300"])
  execFileSync("open", ["-a", "Safari", `${url}&nav=${nav}`], { timeout: 20000 })
  await waitForWindow()
  if (!hasTab) await sizeWindow()
  hasTab = true
  const end = Date.now() + 40000
  while (Date.now() < end) {
    try {
      if (await evaluate<boolean>('document.visibilityState === "visible" && !!window.__t?.ready', 3000)) return
    } catch {}
    await sleep(250)
  }
  throw new Error("the page didn't get ready: " + url)
}
const modifiers: Record<string, string> = {
  ctrl: "command down",
  shift: "shift down",
  alt: "option down",
}
const keyCodes: Record<string, number> = {
  Return: 36,
  Tab: 48,
  BackSpace: 51,
  Escape: 53,
}

// The X server harness's key names, with Ctrl as Cmd.
function keys(actions: string[]) {
  const lines = actions.map((a) => {
    const [kind, value] = [
      a.slice(0, a.indexOf(":")),
      a.slice(a.indexOf(":") + 1),
    ]
    if (kind === "sleep") return `delay ${+value / 1000}`
    if (kind === "type") return `keystroke ${str(value)}`
    if (kind !== "key") throw new Error("Unknown action: " + a)
    const parts = value.split("+")
    const key = parts.pop()!
    const mods = parts.map((m) => {
      if (!(m in modifiers)) throw new Error("Unknown modifier: " + a)
      return modifiers[m]
    })
    const using = mods.length ? ` using {${mods.join(", ")}}` : ""
    if (key in keyCodes) return `key code ${keyCodes[key]}${using}`
    if (/^[a-z]$/.test(key)) return `keystroke ${str(key)}${using}`
    throw new Error("Unknown key: " + a)
  })
  const at = Date.now()
  // Safari can move focus from its find field to the window between steps,
  // and Return then never reaches the find bar.
  const needsField =
    actions.some((a) => a.endsWith("Return")) && !actions.includes("key:ctrl+f")
  const focus = osascript(
    `tell application "System Events"
      set frontmost of process "Safari" to true
      delay 0.2
      set focusRole to "unknown"
      try
        set focusRole to role of (value of attribute "AXFocusedUIElement" of process "Safari")
      end try
      if ${needsField} and focusRole is not "AXTextField" then
        keystroke "f" using {command down}
        delay 0.4
        set focusRole to focusRole & ", refocused"
      end if
      ${lines.join("\n      ")}
      return focusRole
    end tell`,
  )
  return { at, focus }
}

// Every text in Safari's front window outside the page: the find bar's field and count.
function chromeText() {
  try {
    return osascript(
      `on walk(el, depth)
        set out to {}
        if depth > 12 then return out
        tell application "System Events"
          try
            set r to role of el
          on error
            return out
          end try
          if r is "AXWebArea" then return out
          repeat with a in {"AXValue", "AXDescription", "AXTitle", "AXHelp", "AXPlaceholderValue"}
            try
              set v to value of attribute a of el
              if v is not missing value and (class of v is text) and v is not "" then set end of out to (r & " " & a & ": " & v)
            end try
          end repeat
          try
            set kids to UI elements of el
          on error
            set kids to {}
          end try
        end tell
        repeat with k in kids
          set out to out & my walk(k, depth + 1)
        end repeat
        return out
      end walk
      tell application "System Events" to set w to front window of process "Safari"
      set AppleScript's text item delimiters to " | "
      return (my walk(w, 0)) as text`,
      60000,
    )
  } catch (error) {
    return "unreadable: " + String(error).split("\n")[0]
  }
}

// The find field's text and Safari's "n of m matches" label, from chromeText().
function findBar() {
  const text = chromeText()
  return {
    query: /AXTextField AXValue: ([^|]*?) \|/.exec(text)?.[1],
    count:
      /AXButton AXTitle: (\d+ of \d+ matches|[\d,]+ match(?:es)?|Not found) \|/.exec(
        text,
      )?.[1],
  }
}

function capture(file: string) {
  try {
    execFileSync("screencapture", ["-x", file], { timeout: 20000 })
    return file
  } catch (error) {
    console.log("screencapture failed:", String(error).split("\n")[0])
  }
}

function safariVersion() {
  return execFileSync("defaults", [
    "read",
    "/Applications/Safari.app/Contents/Info",
    "CFBundleShortVersionString",
  ])
    .toString()
    .trim()
}


const STATE = (q: string) => `(() => {
  const T = window.__t, q = ${JSON.stringify("Q")}, sel = getSelection(), layer = T.layers[0]
  const out = { sel: String(sel), row: layer && layer.rowOfSelection() }
  out.id = out.row === undefined ? undefined : T.store.rows[out.row]?.id
  if (sel.rangeCount && out.sel) {
    const b = sel.getRangeAt(0).getBoundingClientRect()
    const root = (document.querySelector("[data-root]") ?? document.getElementById("app")).getBoundingClientRect()
    out.box = [b.left, b.top, b.width, b.height].map(Math.round)
    out.inView = b.top >= root.top - 1 && b.bottom <= root.bottom + 1 && b.left >= root.left - 1 && b.right <= root.right + 1
    const own = [...document.querySelectorAll("fl-text:not([inert])")].map((e) => ({ e, s: e.dataset.text.toLowerCase(), r: e.getBoundingClientRect() }))
      .find((o) => o.s.includes(q) && o.r.width && Math.abs(o.r.top + o.r.bottom - b.top - b.bottom) < 20)
    if (own) {
      out.dl = own.s.startsWith(q) ? Math.round((b.left - own.r.left) * 10) / 10 : null
      out.dr = own.s.endsWith(q) ? Math.round((b.right - own.r.right) * 10) / 10 : null
      out.dy = Math.round((b.top + b.bottom - own.r.top - own.r.bottom) * 5) / 10
      const c = getComputedStyle(own.e); out.style = [c.fontWeight, c.color, getComputedStyle(own.e.parentElement).textAlign].join(" ")
      const row = own.e.closest(T.rowSel); out.appRow = row && (T.idFor?.(row) ?? row.getAttribute(T.idOf))
    }
  }
  return out
})()`.replace('"Q"', JSON.stringify(q))
interface Case { app: string; q: string; mode?: string; steps?: number; system?: boolean; dir?: string }
const cases: Case[] = [
  { app: "tan", q: "ord-02600", mode: "layer", steps: 1, dir: "main/" },
  { app: "tan", q: "ord-02607", mode: "layer", steps: 1, dir: "main/" },
  { app: "tan", q: "ord-00005", mode: "layer", steps: 1, dir: "main/" },
  { app: "tan", q: "ord-00000", mode: "layer", steps: 1, dir: "main/" },
  { app: "tan", q: "ord-02607", steps: 1 },
  { app: "tan", q: "overdue", steps: 2 },
  { app: "tan", q: "7777.70", steps: 2 },
  { app: "tan&dark", q: "overdue", steps: 2 },
  { app: "tan&dark", q: "7777.70", steps: 2, system: true },
  { app: "mui", q: "zebrafish" },
  { app: "mui", q: "overdue", steps: 1 },
  { app: "rdg", q: "zebrafish", steps: 2 },
  { app: "antd", q: "7777.70", steps: 2 },
  { app: "ag&select", q: "zebrafish" },
  { app: "ag&select", q: "overdue", steps: 1 },
]
const only = process.env.ONLY?.split(",").map(Number)
console.log("Safari", safariVersion())
quitSafari()
const probes = [["WebKitPreferences.acceleratedDrawingEnabled"], ["WebKitAcceleratedDrawingEnabled"], ["WebKitDebugAcceleratedDrawingEnabled"], ["WebKitPreferences.acceleratedCompositingEnabled"], ["WebKitDebugAcceleratedCompositingEnabled"], ["WebKitDebugAcceleratedDrawingEnabled", "WebKitAcceleratedDrawingEnabled", "WebKitPreferences.acceleratedDrawingEnabled", "WebKitDebugCanvasUsesAcceleratedDrawing", "WebKitDebugAcceleratedCompositingEnabled", "WebKitAcceleratedCompositingEnabled", "WebKitPreferences.acceleratedCompositingEnabled"]]
for (const names of probes) {
  for (const n of names) execFileSync("defaults", ["write", "com.apple.Safari", n, "-bool", "NO"])
  try {
    await open(`${base}index.html?app=tan&mode=bare`); await sleep(1200)
    const f = path.join(outDir, `probe-${names.length > 1 ? "all" : names[0]}.png`)
    capture(f); console.log("probe", names[0], names.length, "bytes", fs.statSync(f).size)
  } catch (e) { console.log("probe", names[0], String(e)) }
  if (names.length === 1) execFileSync("defaults", ["delete", "com.apple.Safari", names[0]])
  quitSafari()
}
for (const n of probes.at(-1)!) execFileSync("defaults", ["write", "-g", n, "-bool", "NO"])
const lines = (join: string, filler = "") => Array.from({ length: 9 }, (_, i) => `${filler}Row ${i}${i === 4 ? " Zebrafish" : ""} text`).join(join)
const variants: Record<string, [string, string]> = {
  pre: ["", lines("\n")],
  selection: [".x::selection{background:transparent}", lines("\n")],
  strut: [".x b{display:inline-block;height:40px;vertical-align:top}", lines("\n", "<b></b>")],
  blocks: [".x div{height:40px}", `<div>${lines("</div><div>")}</div>`],
}
for (const [name, [css, body]] of Object.entries(variants)) {
  fs.writeFileSync(path.join(site, `v-${name}.html`), `<!doctype html><head><title>v</title></head><style>.x{white-space:pre;font:14px/40px sans-serif;margin:20px}${css}</style><div class=x>${body}</div><script>window.__t={ready:true}</script>`)
  try {
    await open(`${base}v-${name}.html?x=1`); await sleep(500)
    keys(["key:ctrl+f", "sleep:500", "type:zebrafish"]); await sleep(2500)
    capture(path.join(outDir, `variant-${name}.png`)); console.log("variant", name, findBar().count)
  } catch (e) { console.log("variant", name, String(e).slice(0, 200)) }
}
const WIDTHS = String.raw`(() => {
  const out = [], ctx = document.createElement("canvas").getContext("2d"), range = document.createRange()
  const w = document.createTreeWalker(document.querySelector(".fl-layer"), NodeFilter.SHOW_TEXT)
  while (w.nextNode() && out.length < 24) {
    const n = w.currentNode, el = n.parentElement
    if (!/^\t?\d+\.\d\d$/.test(n.data)) continue
    const text = n.data.trim(), own = [...document.querySelectorAll("fl-text")].find((e) => e.dataset.text === text)
    if (!own) continue
    const c = getComputedStyle(el); ctx.font = c.fontWeight + " " + c.fontSize + " " + c.fontFamily
    const box = (e) => { const q = e.getBoundingClientRect(); return [q.left, q.right, q.width].map((v) => +v.toFixed(2)) }
    const r = (a, b) => { range.setStart(n, a); range.setEnd(n, b); return box(range) }
    out.push({ text, canvas: +ctx.measureText(text).width.toFixed(2), full: r(0, n.length), partial: r(n.data.indexOf(text), n.length), own: box(own), before: box(n.previousElementSibling), after: n.nextElementSibling && box(n.nextElementSibling) })
  }
  return out
})()`.replaceAll("\\\\", "\\")
try {
  await open(`${base}index.html?app=tan&mode=app`); await sleep(1000)
  console.log("widths", JSON.stringify(await evaluate(WIDTHS)))
} catch (e) { console.log("widths", String(e)) }
let isDark = false
let bad = 0
for (const [n, c] of cases.entries()) {
  if (only && !only.includes(n)) continue
  const mode = c.mode ?? "app"
  const tag = `${String(n).padStart(2, "0")}-${c.app.replaceAll("&", "-")}-${mode}-${c.q}${c.dir ? "-main" : ""}${c.system ? "-system" : ""}`
  const t0 = Date.now()
  try {
    if (!!c.system !== isDark) {
      osascript(`tell application "System Events" to tell appearance preferences to set dark mode to ${!!c.system}`)
      isDark = !!c.system
      await sleep(1500)
    }
    for (let k = 1; ; k++)
      try { await open(`http://127.0.0.1:${new URL(base).port}/${c.dir ?? ""}index.html?app=${c.app}&mode=${mode}`); break }
      catch (error) { console.log(tag, "retry", String(error)); capture(path.join(outDir, tag + "-setup.png")); if (k === 2) throw error; quitSafari() }
    await sleep(700)
    capture(path.join(outDir, tag + "-before.png"))
    const want = await evaluate<string[]>(`window.__t.store.rows.flatMap((r) => window.__t.cells(r).some((c) => c.toLowerCase().includes(${JSON.stringify(c.q)})) ? [r.id] : [])`)
    const total = c.steps ?? want.length + 2
    for (let i = 0; i < total; i++) {
      const isBack = !c.steps && i === total - 1
      keys(i ? [isBack ? "key:shift+Return" : "key:Return"] : ["key:ctrl+f", "sleep:500", "type:" + c.q])
      await sleep(i ? 1500 : 3000)
      let bar = findBar()
      if (!i && bar.query !== c.q) { console.log(tag, "retyping over", bar.query); keys(["key:ctrl+a", "type:" + c.q]); await sleep(3000); bar = findBar() }
      const at = isBack ? (total - 3) % want.length : i % want.length
      const st = await evaluate<Record<string, unknown>>(STATE(c.q))
      capture(path.join(outDir, `${tag}-${i}.png`))
      const isOk = mode !== "app" || (st.id === want[at] && st.appRow === want[at] && st.inView)
      if (!isOk) bad++
      console.log(JSON.stringify({ tag, i, back: isBack || undefined, ok: isOk, want: want[at], expectCount: `${at + 1} of ${want.length}`, count: bar.count, ...st }))
    }
  } catch (error) { bad++; capture(path.join(outDir, tag + "-error.png")); console.log(tag, "ERROR", String(error)) }
  try { keys(["key:Escape"]) } catch {}
  console.log(tag, Math.round((Date.now() - t0) / 1000) + " s")
}
console.log("bad steps:", bad)
process.exit(0)
