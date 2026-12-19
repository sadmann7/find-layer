// Runs the test page's scenarios against Safari's real find bar on a Mac.
//
// Keys go through System Events, as a person's keyboard would, so the find bar
// opens and steps as it does by hand. Pages open with `open -a Safari`, and a
// script the server adds to the page answers the harness's questions over
// HTTP, so neither WebDriver nor Apple events to Safari are needed. After every
// key the screen is captured and the find bar's text is read through the
// accessibility tree.
//
// osascript needs Accessibility and Automation access to System Events, which
// GitHub's macOS runners grant. Apple events to Safari itself wait on a
// consent prompt there.
//
// Usage: node test/find/safari.ts [rows] [scenario,...|all] [list] [extra=params]
//        node test/find/safari.ts probe
import { execFileSync, spawn } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { sleep } from "../../bench/lib.ts"
import { scenarios } from "./scenarios.ts"

const here = import.meta.dirname
const root = path.resolve(here, "../..")
const site = path.join(root, "site")
const args = process.argv.slice(2)
const isProbe = args[0] === "probe"
const [rowsArg = "10000", onlyArg, list = "own", extra = ""] = isProbe
  ? ["10000", "order"]
  : args
const N = +rowsArg
const { Q, scripts } = scenarios(N)
const names =
  onlyArg && onlyArg !== "all" ? onlyArg.split(",") : Object.keys(scripts)
const outDir = path.join(
  root,
  "results/find",
  (isProbe ? "safari-probe" : `safari-${N}`) +
    (list === "own" ? "" : `-${list}`) +
    (extra ? "-" + extra.replace(/[=&]/g, "-") : ""),
)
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
const waiting: http.ServerResponse[] = []
const queue: { id: number; expr: string; nav: number }[] = []
const replies = new Map<
  number,
  (out: { value?: unknown; error?: string }) => void
>()

function deliver() {
  while (queue.length && waiting.length) {
    const res = waiting.shift()!
    if (res.destroyed || res.writableEnded) continue
    const navOf = (res as http.ServerResponse & { nav?: number }).nav
    const i = queue.findIndex((c) => c.nav === navOf)
    if (i < 0) {
      waiting.push(res)
      return
    }
    const [cmd] = queue.splice(i, 1)
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify(cmd))
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x")
  if (url.pathname === "/__rpc" && req.method === "GET") {
    Object.assign(res, { nav: Number(url.searchParams.get("nav")) })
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
  const type = types[path.extname(file)] || "application/octet-stream"
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" })
  if (type === "text/html")
    res.end(fs.readFileSync(file, "utf8").replace("<head>", "<head>" + bridge))
  else fs.createReadStream(file).pipe(res)
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`

async function evaluate<T>(expr: string, timeout = 10000): Promise<T> {
  const id = ++rpcId
  const out = await new Promise<{ value?: unknown; error?: string }>(
    (resolve, reject) => {
      const timer = setTimeout(() => {
        replies.delete(id)
        const i = queue.findIndex((c) => c.id === id)
        if (i >= 0) queue.splice(i, 1)
        reject(new Error(`no answer from the page in ${timeout} ms: ${expr}`))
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

function sizeWindow() {
  try {
    osascript(`tell application "System Events" to tell process "Safari"
      set position of front window to {0, 25}
      set size of front window to {1400, 1000}
    end tell`)
  } catch (error) {
    console.log("couldn't size the window:", String(error).split("\n")[0])
  }
}

async function open(url: string) {
  nav++
  const full = url.replace(/(#|$)/, `&nav=${nav}$1`)
  if (hasTab) keys(["key:Escape", "sleep:200", "key:ctrl+w", "sleep:300"])
  execFileSync("open", ["-a", "Safari", full], { timeout: 20000 })
  if (!hasTab) {
    await sleep(3000)
    sizeWindow()
  }
  hasTab = true
  const end = Date.now() + 300000
  while (Date.now() < end) {
    try {
      if (
        await evaluate<string>("document.documentElement.dataset.ready", 3000)
      )
        return
    } catch {}
    await sleep(250)
  }
  throw new Error("the page didn't get ready: " + full)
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
    const parts = value.split("+")
    const key = parts.pop()!
    const mods = parts.map((m) =>
      m === "ctrl"
        ? "command down"
        : m === "shift"
          ? "shift down"
          : m + " down",
    )
    const using = mods.length ? ` using {${mods.join(", ")}}` : ""
    const codes: Record<string, number> = { Return: 36, Escape: 53 }
    return key in codes
      ? `key code ${codes[key]}${using}`
      : `keystroke ${str(key)}${using}`
  })
  const at = Date.now()
  osascript(
    `tell application "System Events"
      set frontmost of process "Safari" to true
      delay 0.2
      ${lines.join("\n      ")}
    end tell`,
  )
  return at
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

// Scenarios that step through every match, so each step's index follows from the rows.
const counted = new Set(["order", "drawn", "edges", "handoff"])
function expectedCount(id: string, rows: number[], i: number) {
  if (!counted.has(id)) return
  const all = [...new Set(rows)].sort((a, b) => a - b)
  return `${all.indexOf(rows[i]) + 1} of ${all.length} matches`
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

async function waitIdle(ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const pending = await evaluate<number>("window.__test.state().pending")
    if (!pending) return
    await sleep(200)
  }
}

type PageState = ReturnType<Window["__test"]["state"]>
const scenarioUrl = (id: string) =>
  `${base}index.html?n=${N}&scenario=${id}${list === "own" ? "" : "&list=" + list}${extra ? "&" + extra : ""}` +
  (id === "deep" ? `#:~:text=${Q.deep}` : "")

const version = safariVersion()
quitSafari()

if (isProbe) {
  // What Safari's WebDriver reaches, next to what System Events reaches.
  const report: Record<string, unknown> = { safari: version }
  const driver = spawn("safaridriver", ["-p", "4799"], { stdio: "inherit" })
  await sleep(2000)
  const wd = async (method: string, p: string, body?: object) => {
    const r = await fetch("http://127.0.0.1:4799" + p, {
      method,
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
    })
    return (await r.json()) as {
      value: Record<string, unknown> & { sessionId?: string }
    }
  }
  try {
    const s = await wd("POST", "/session", {
      capabilities: { alwaysMatch: { browserName: "safari" } },
    })
    const sid = s.value.sessionId
    report.webdriverSession = sid ? "started" : s.value
    if (!sid) capture(path.join(outDir, "webdriver-no-session.png"))
    if (sid) {
      nav++
      await wd("POST", `/session/${sid}/url`, {
        url: scenarioUrl("order") + `&nav=${nav}`,
      })
      await sleep(1500)
      const ready = await wd("POST", `/session/${sid}/execute/sync`, {
        script: "return document.documentElement.dataset.ready",
        args: [],
      })
      report.webdriverReady = ready.value
      report.webdriverBridge = await evaluate("1 + 1", 5000).catch(String)
      try {
        keys(["key:ctrl+f", "sleep:400", "type:" + Q.order])
        report.webdriverKeys = "sent"
      } catch (error) {
        report.webdriverKeys = String(error).split("\n")[0]
      }
      await sleep(3000)
      capture(path.join(outDir, "webdriver-cmd-f.png"))
      report.webdriverChrome = chromeText()
      const state = await wd("POST", `/session/${sid}/execute/sync`, {
        script:
          "const s = window.__test.state(); return { findStarted: s.findStarted, obs: s.obs, selection: s.selection }",
        args: [],
      })
      report.webdriverState = state.value
      await wd("DELETE", `/session/${sid}`)
    }
  } catch (error) {
    report.webdriverError = String(error)
  }
  driver.kill()
  quitSafari()
  try {
    await open(scenarioUrl("order"))
    keys(["key:ctrl+f", "sleep:400", "type:" + Q.order])
    await sleep(3500)
    capture(path.join(outDir, "app-cmd-f.png"))
    report.appChrome = chromeText()
    report.appState = await evaluate(
      "(() => { const s = window.__test.state(); return { findStarted: s.findStarted, obs: s.obs, selection: s.selection } })()",
    )
    keys(["key:Return"])
    await sleep(1500)
    report.appChromeAfterReturn = chromeText()
    report.appStateAfterReturn = await evaluate("window.__test.state().obs")
    keys(["key:Escape"])
  } catch (error) {
    report.appError = String(error)
    capture(path.join(outDir, "app-error.png"))
  }
  fs.writeFileSync(
    path.join(outDir, "probe.json"),
    JSON.stringify(report, null, 2),
  )
  console.log(JSON.stringify(report, null, 2))
  server.close()
  process.exit(0)
}

interface Result {
  steps: {
    keys?: string[]
    at?: number
    expected: number
    reached?: number
    via?: string
    inView?: boolean
    query?: string
    count?: string
    expectedCount?: string
    retyped?: boolean
    shot?: string
  }[]
  verdict?: PageState["verdict"] | "error"
  error?: string
  obs?: PageState["obs"]
}
const results = {
  browser: "safari",
  version,
  rows: N,
  list,
  extra,
  date: new Date().toISOString(),
  scenarios: {} as Record<string, Result>,
  report: "",
}

for (const id of names) {
  const entry: Result = { steps: [] }
  results.scenarios[id] = entry
  const started = Date.now()
  try {
    await open(scenarioUrl(id))
    await sleep(id === "deep" ? 4000 : 800)
    const script = scripts[id]
    for (let i = 0; i < script.length; i++) {
      const [actions, wait] = script[i]
      const at = keys(actions)
      await sleep(wait)
      await waitIdle()
      let bar = findBar()
      // Safari can drop the first letter typed into a find bar that just opened.
      const typed = actions.find((a) => a.startsWith("type:"))?.slice(5)
      const retyped = typed !== undefined && bar.query !== typed
      if (retyped) {
        keys(["key:ctrl+a", "type:" + typed])
        await sleep(wait)
        await waitIdle()
        bar = findBar()
      }
      const state = await evaluate<PageState>("window.__test.state()")
      const shot = capture(path.join(outDir, `${id}-${i}.png`))
      const o = state.obs[i]
      const step = {
        keys: actions,
        at,
        expected: state.expected![i],
        reached: o?.row,
        via: o?.via,
        inView: o?.inView,
        ...bar,
        expectedCount: expectedCount(id, state.expected!, i),
        retyped,
        shot: shot && path.basename(shot),
      }
      entry.steps.push(step)
      console.log(
        `safari ${id} step ${i + 1}: expected ${step.expected} reached ${step.reached} (${step.via ?? "-"}${o && !o.inView ? ", off screen" : ""}); bar "${step.query}" ${step.count ?? "no count"}${step.expectedCount ? ", expected " + step.expectedCount : ""}${retyped ? "; retyped the query" : ""}`,
      )
    }
    if (id === "deep") {
      const shot = capture(path.join(outDir, `${id}-0.png`))
      const s = await evaluate<PageState>("window.__test.state()")
      entry.steps.push({
        expected: s.expected![0],
        reached: s.obs[0]?.row,
        via: s.obs[0]?.via,
        inView: s.obs[0]?.inView,
        shot: shot && path.basename(shot),
      })
    }
    await evaluate("window.__test.finish()")
    const final = await evaluate<PageState>("window.__test.state()")
    entry.verdict = final.verdict ?? "error"
    if (
      entry.steps.some(
        (st) => st.expectedCount && st.count !== st.expectedCount,
      )
    )
      entry.verdict = "fail"
    entry.obs = final.obs
    console.log(
      `safari ${id}: ${entry.verdict.toUpperCase()} in ${Math.round((Date.now() - started) / 1000)} s`,
    )
  } catch (error) {
    entry.verdict = "error"
    entry.error = String(error)
    capture(path.join(outDir, `${id}-error.png`))
    console.log(`safari ${id}: ERROR ${error}`)
  }
  try {
    keys(["key:Escape"])
  } catch {}
  await sleep(300)
}

results.report = await evaluate<string>("window.__test.report()").catch(String)
fs.writeFileSync(
  path.join(outDir, "results.json"),
  JSON.stringify(results, null, 2),
)
server.close()
const failed = Object.entries(results.scenarios).filter(
  ([, s]) => s.verdict !== "pass",
)
console.log(
  `Safari ${version} at ${N} rows (${list} list${extra ? ", " + extra : ""}): ${names.length - failed.length}/${names.length} passed${failed.length ? "; not passed: " + failed.map(([k, s]) => k + "=" + s.verdict).join(", ") : ""}`,
)
process.exitCode = failed.length ? 1 : 0
