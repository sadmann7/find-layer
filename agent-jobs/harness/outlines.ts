// Where Safari draws its find outlines around a short scroller.
// Usage: node harness/outlines.ts <out>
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
    if (/^[a-z0-]$/.test(key)) return `keystroke ${str(key)}${using}`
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


const BASE_CSS = "body{padding-top:200px!important;height:360px}#bar{position:absolute;top:8px}#app,.grid{height:200px!important}"
// Matches in shown text, by where they sit against the scroller.
const COUNT = (q: string, sel: string) => `(() => {
  const g = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(), out = { above: 0, inside: 0, below: 0, offscreen: 0 }
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), r = document.createRange()
  while (w.nextNode()) {
    const n = w.currentNode, s = n.data.toLowerCase()
    if (n.parentElement.closest("[hidden],[inert],script,style")) continue
    for (let i = s.indexOf(${JSON.stringify(q)}); i >= 0; i = s.indexOf(${JSON.stringify(q)}, i + 1)) {
      r.setStart(n, i); r.setEnd(n, i + ${q.length}); const b = r.getBoundingClientRect()
      if (!b.width) continue
      out[b.bottom <= 0 || b.top >= innerHeight ? "offscreen" : b.bottom <= g.top ? "above" : b.top >= g.bottom ? "below" : "inside"]++
    }
  }
  return { ...out, grid: [g.left, g.top, g.width, g.height], scroll: document.querySelector(${JSON.stringify(sel)}).scrollTop, view: [screenX, screenY, outerHeight - innerHeight, innerWidth, innerHeight, devicePixelRatio], sel: String(getSelection()) }
})()`
interface Case { name: string; url: string; css?: string; pos?: number; grid?: string; q?: string; steps?: number; isDrag?: boolean }
const tan = (mode: string, extra = "") => `index.html?app=tan&dark&n=1000&mode=${mode}${extra}`
const cases: Case[] = []
for (const mode of ["bare", "layer", "app"]) for (const [p, at] of [["top", 0], ["middle", 500], ["end", 999]] as const) cases.push({ name: `${mode}-${p}`, url: tan(mode), pos: at })
const fixes: Record<string, string> = {
  "parent-hidden": "#app{overflow:hidden}", "parent-clip": "#app{overflow:clip}", "parent-contain": "#app{contain:paint}", "parent-clippath": "#app{clip-path:inset(0)}",
  "self-contain": ".grid{contain:paint}", "self-clippath": ".grid{clip-path:inset(0)}", "self-visibility": ".grid{visibility:hidden}.grid>*{visibility:visible}",
  "group-cv": ".fl-group{content-visibility:auto}", "row-cv": ".row{content-visibility:auto}",
}
for (const [k, css] of Object.entries(fixes)) cases.push({ name: `${k === "row-cv" ? "bare" : "layer"}-${k}`, url: tan(k === "row-cv" ? "bare" : "layer"), css, pos: 500 })
for (const mode of ["bare", "app"]) cases.push({ name: `${mode}-parent-clip`, url: tan(mode), css: fixes["parent-clip"], pos: 500 })
for (const k of ["none", "clip"]) cases.push({ name: `steps-${k}`, url: tan("layer"), css: k === "clip" ? fixes["parent-clip"] : "", steps: 4 }, { name: `far-${k}`, url: tan("layer").replace("n=1000", "n=5000"), css: k === "clip" ? fixes["parent-clip"] : "", q: "zebrafish", steps: 4 })
for (const mode of ["bare", "layer", "app"]) for (const k of ["none", "clip"]) cases.push({ name: `drag-${mode}-${k}`, url: tan(mode, "&mouse"), css: k === "clip" ? fixes["parent-clip"] : "", pos: 500, isDrag: true })
function drag(x0: number, y0: number, x1: number, y1: number) {
  const js = `ObjC.import("CoreGraphics"); const ev = (t, x, y) => { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, t, { x, y }, 0)); delay(0.03) }; ev(5, ${x0}, ${y0}); ev(1, ${x0}, ${y0}); for (let i = 1; i <= 8; i++) ev(6, ${x0} + (${x1} - ${x0}) * i / 8, ${y0} + (${y1} - ${y0}) * i / 8); ev(2, ${x1}, ${y1})`
  execFileSync("osascript", ["-l", "JavaScript", "-e", js], { timeout: 15000 })
}
const plain: Record<string, string> = { none: "", clip: "#wrap{overflow:clip}", hidden: "#s{overflow:hidden}", iframe: "" }
const lines = Array.from({ length: 40 }, (_, i) => `<p>Row ${i} overdue</p>`).join("")
const page = (css: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>m</title></head><style>body{margin:0;padding:200px 40px 0;font:16px/30px sans-serif}p{margin:0}#s{height:150px;width:400px;overflow:auto;border:1px solid}#wrap{width:402px}${css}</style>${body}<script>window.__t={ready:true}</script></html>`
for (const [k, css] of Object.entries(plain)) {
  const body = k === "iframe" ? `<iframe id="s" srcdoc="${`<style>body{font:16px/30px sans-serif}p{margin:0}</style>${lines}`.replaceAll('"', "&quot;")}"></iframe>` : `<div id="wrap"><div id="s">${lines}</div></div><script>s.scrollTop=450</script>`
  fs.writeFileSync(path.join(site, `m-${k}.html`), page(css, body))
  cases.push({ name: `plain-${k}`, url: `m-${k}.html?x=1`, grid: "#s" })
}
for (const k of ["none", "clip"]) cases.push({ name: `rdg-${k}`, url: `index.html?app=rdg&dark&n=1000&mode=layer`, css: ".rdg{height:200px!important;block-size:200px!important}" + (k === "clip" ? fixes["parent-clip"] : ""), pos: 500 })
for (const [mode, k] of [["bare", "none"], ["layer", "none"], ["layer", "clip"]]) for (const [p, at] of [["middle", 500], ["end", 999]] as const) cases.push({ name: `tall-${mode}-${k}-${p}`, url: tan(mode), css: "body{padding-top:420px!important}" + (k === "clip" ? fixes["parent-clip"] : ""), pos: at })
for (const app of ["ag", "mui", "rdg"]) cases.push({ name: `lib-${app}`, url: `index.html?app=${app}&dark&n=1000&mode=layer`, pos: 500, css: "" })
console.log("Safari", safariVersion(), execFileSync("sw_vers", ["-productVersion"]).toString().trim())
quitSafari()
// The runner's screen captures only show page content that WebKit draws without acceleration.
for (const k of ["WebKitDebugAcceleratedDrawingEnabled", "WebKitPreferences.acceleratedDrawingEnabled"]) execFileSync("defaults", ["write", "com.apple.Safari", k, "-bool", "NO"])
execFileSync("defaults", ["write", "com.apple.dock", "autohide", "-bool", "YES"])
try { execFileSync("killall", ["Dock"]) } catch {}
await sleep(1500)
const only = process.env.ONLY && new RegExp(process.env.ONLY)
for (const c of cases) {
  if (only && !only.test(c.name)) continue
  const t0 = Date.now(), q = c.q ?? "overdue", grid = c.grid ?? (/^(lib|rdg)/.test(c.name) ? "#app" : ".grid")
  try {
    for (let k = 1; ; k++) try { await open(base + c.url); break } catch (e) { console.log(c.name, "retry", String(e).slice(0, 150)); if (k === 2) throw e; quitSafari() }
    const css = c.grid ? "" : BASE_CSS + (c.css ?? "")
    await evaluate(`{ const s = document.createElement("style"); s.textContent = ${JSON.stringify(css)}; document.head.append(s); dispatchEvent(new Event("resize")); 1 }`)
    if (c.name.startsWith("tall")) { keys(["key:ctrl+0", "sleep:200", "key:ctrl+-", "sleep:200", "key:ctrl+-", "sleep:200", "key:ctrl+-"]); await sleep(900) }
    const go = async () => { if (c.pos !== undefined) { await evaluate(`(window.__t.scrollTo(${c.pos}), 1)`); await sleep(500) } }
    await go()
    capture(path.join(outDir, c.name + "-before.png"))
    if (c.isDrag) {
      const [x, y] = await evaluate<number[]>(`(() => { const b = document.querySelector(".grid").getBoundingClientRect(); return [screenX + b.left, screenY + outerHeight - innerHeight + b.top] })()`)
      drag(x + 125, y + 90, x + 420, y + 170); await sleep(400)
      capture(path.join(outDir, c.name + ".png"))
      console.log(c.name, "selected", JSON.stringify(await evaluate("String(getSelection())")))
      continue
    }
    for (let i = 0; i <= (c.steps ?? 0); i++) {
      keys(i ? ["key:Return"] : ["key:ctrl+f", "sleep:400", "type:" + q])
      await sleep(i ? 900 : 1700)
      let bar = findBar()
      if (!i && bar.query !== q) { console.log(c.name, "retyping over", bar.query); keys(["key:ctrl+a", "type:" + q]); await sleep(1700); bar = findBar() }
      if (!i && c.pos !== undefined && !c.url.includes("mode=bare")) { await go(); await sleep(500) }
      capture(path.join(outDir, `${c.name}${c.steps ? "-" + i : ""}.png`))
      const row = await evaluate(`window.__t.layers?.[0]?.rowOfSelection?.()`)
      console.log(JSON.stringify({ name: c.name, i, count: bar.count, row, ...(await evaluate<object>(COUNT(q, grid))) }))
    }
  } catch (e) { capture(path.join(outDir, c.name + "-error.png")); console.log(c.name, "ERROR", String(e).slice(0, 300)) }
  try { keys(["key:Escape"]) } catch {}
  console.log(c.name, Math.round((Date.now() - t0) / 1000) + " s")
}
process.exit(0)
