// Runs the test page's scenarios against Safari's real find bar on a Mac.
//
// Keys go through System Events, as a person's keyboard would, so the find bar
// opens and steps as it does by hand. A WebDriver window can't be used: Safari
// locks it against outside input and asks to stop the session. Pages open with
// `open -a Safari` instead, and a script the server adds to the page answers
// the harness's questions over HTTP. After every key the screen is captured and
// the find bar's text and "n of m matches" are read through the accessibility
// tree.
//
// osascript needs Accessibility and Automation access to System Events, which
// GitHub's macOS runners grant. Apple events sent to Safari itself time out there.
//
// Usage: node test/find/safari.ts [rows] [scenario,...|all] [list] [extra=params].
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
const [rowsArg = "100000", onlyArg, list = "own", extra = ""] = args
const N = +rowsArg
const { Q, scripts } = scenarios(N)
const names =
  onlyArg && onlyArg !== "all" ? onlyArg.split(",") : Object.keys(scripts)
const outDir = path.join(
  root,
  "results/find",
  `safari-${N}` +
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
(() => {
  const nav = new URLSearchParams(location.search).get("nav") || ""
  const reportError = (msg) => {
    fetch("/__log?nav=" + nav, {
      method: "POST",
      body: String(msg),
      signal: AbortSignal.timeout(2000),
    }).catch(() => {})
  }
  addEventListener("error", (e) => reportError(e.message || e.error))
  addEventListener("unhandledrejection", (e) => reportError(e.reason))
  ;(async () => {
    for (;;) {
      try {
        const r = await fetch("/__rpc?nav=" + nav, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        })
        if (r.status !== 200) continue
        const { id, expr } = await r.json()
        let out
        try {
          out = { value: await (0, eval)(expr) }
        } catch (e) {
          out = { error: String(e) }
        }
        const body = JSON.stringify(out ?? null)
        for (let tries = 0; tries < 2; tries++) {
          try {
            const p = await fetch("/__rpc/" + id, {
              method: "POST",
              body,
              signal: AbortSignal.timeout(5000),
            })
            if (p.ok) break
          } catch {}
          await new Promise((r) => setTimeout(r, 150))
        }
      } catch {
        await new Promise((r) => setTimeout(r, 200))
      }
    }
  })()
})()
</script>`

interface NavStats {
  html: number
  appJs: number
  polls: number
  lastPollAt: number
  delivered: number
  replied: number
  errors: string[]
}
interface Waiter {
  res: http.ServerResponse
  nav: number
  timer: ReturnType<typeof setTimeout>
}

let nav = 0
let rpcId = 0
const navStats = new Map<number, NavStats>()
const waiting: Waiter[] = []
const queue: { id: number; expr: string; nav: number; sent: boolean }[] = []
const replies = new Map<
  number,
  { resolve: (out: { value?: unknown; error?: string }) => void }
>()

function statsFor(n: number) {
  let st = navStats.get(n)
  if (!st) {
    st = {
      html: 0,
      appJs: 0,
      polls: 0,
      lastPollAt: 0,
      delivered: 0,
      replied: 0,
      errors: [],
    }
    navStats.set(n, st)
  }
  return st
}

function formatNavStats(n: number) {
  const st = navStats.get(n)
  if (!st) return "no server activity"
  const age = st.lastPollAt ? `${Date.now() - st.lastPollAt} ms ago` : "never"
  const errs = st.errors.length ? `, pageErrors=${st.errors.join("; ")}` : ""
  return `html=${st.html}, appJs=${st.appJs}, polls=${st.polls} (last ${age}), delivered=${st.delivered}, replied=${st.replied}${errs}`
}

function dropWaiter(waiter: Waiter) {
  clearTimeout(waiter.timer)
  const i = waiting.indexOf(waiter)
  if (i >= 0) waiting.splice(i, 1)
}

function deliver() {
  for (let w = 0; w < waiting.length;) {
    const waiter = waiting[w]
    if (
      waiter.res.destroyed ||
      waiter.res.writableEnded ||
      waiter.res.socket?.destroyed
    ) {
      dropWaiter(waiter)
      continue
    }
    if (waiter.nav !== nav) {
      w++
      continue
    }
    const cmd = queue.find((c) => c.nav === nav && !c.sent)
    if (!cmd) return
    cmd.sent = true
    dropWaiter(waiter)
    statsFor(nav).delivered++
    waiter.res.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
      connection: "close",
    })
    waiter.res.end(JSON.stringify({ id: cmd.id, expr: cmd.expr }))
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x")
  if (url.pathname === "/__rpc" && req.method === "GET") {
    const reqNav = Number(url.searchParams.get("nav"))
    const st = statsFor(reqNav)
    st.polls++
    st.lastPollAt = Date.now()
    // The page runs one RPC at a time, so a fresh poll means any earlier
    // delivery or its reply was lost and must be sent again.
    for (const cmd of queue) if (cmd.nav === reqNav) cmd.sent = false
    const waiter: Waiter = {
      res,
      nav: reqNav,
      timer: setTimeout(() => {
        dropWaiter(waiter)
        if (!res.writableEnded)
          res
            .writeHead(204, {
              "cache-control": "no-store",
              connection: "close",
            })
            .end()
      }, 5000),
    }
    waiting.push(waiter)
    res.on("close", () => dropWaiter(waiter))
    deliver()
    return
  }
  if (url.pathname.startsWith("/__rpc/") && req.method === "POST") {
    let body = ""
    req.on("data", (d) => (body += d))
    req.on("end", () => {
      const id = Number(url.pathname.slice(7))
      const entry = replies.get(id)
      if (entry) {
        statsFor(nav).replied++
        try {
          entry.resolve(JSON.parse(body || "null") ?? {})
        } catch (error) {
          entry.resolve({ error: String(error) })
        }
      }
      res
        .writeHead(204, { "cache-control": "no-store", connection: "close" })
        .end()
    })
    return
  }
  if (url.pathname === "/__log" && req.method === "POST") {
    let body = ""
    req.on("data", (d) => (body += d))
    req.on("end", () => {
      const reqNav = Number(url.searchParams.get("nav")) || nav
      if (body) statsFor(reqNav).errors.push(body.slice(0, 200))
      res
        .writeHead(204, { "cache-control": "no-store", connection: "close" })
        .end()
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
  const reqNav = Number(url.searchParams.get("nav")) || nav
  if (url.pathname === "/index.html") statsFor(reqNav).html++
  else if (url.pathname === "/lib/app.js") statsFor(reqNav).appJs++
  const type = types[path.extname(file)] || "application/octet-stream"
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" })
  if (type === "text/html")
    res.end(fs.readFileSync(file, "utf8").replace("<head>", "<head>" + bridge))
  else fs.createReadStream(file).pipe(res)
})
server.keepAliveTimeout = 60000
server.headersTimeout = 65000
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/`

// A first search over 100,000 rows can keep the page busy for seconds, so reads wait long.
async function evaluate<T>(expr: string, timeout = 30000): Promise<T> {
  const id = ++rpcId
  const out = await new Promise<{ value?: unknown; error?: string }>(
    (resolve, reject) => {
      const cmd = { id, expr, nav, sent: false }
      const removeCmd = () => {
        const i = queue.indexOf(cmd)
        if (i >= 0) queue.splice(i, 1)
      }
      const entry = {
        resolve: (o: { value?: unknown; error?: string }) => {
          clearTimeout(timer)
          replies.delete(id)
          removeCmd()
          resolve(o)
        },
      }
      const timer = setTimeout(() => {
        replies.delete(id)
        removeCmd()
        const polls = waiting.filter((w) => w.nav === nav).length
        reject(
          new Error(
            `no answer from the page in ${timeout} ms (${polls} polls waiting, ${cmd.sent ? "command delivered" : "command queued"}; ${formatNavStats(nav)}): ${expr}`,
          ),
        )
      }, timeout)
      replies.set(id, entry)
      queue.push(cmd)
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

function safariRunning() {
  try {
    execFileSync("pgrep", ["-x", "Safari"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

function windowCount() {
  try {
    return Number(
      osascript(
        `tell application "System Events"
          if not (exists process "Safari") then return 0
          return count of windows of process "Safari"
        end tell`,
        2000,
      ),
    )
  } catch {
    return undefined
  }
}

async function quitSafari() {
  try {
    execFileSync("killall", ["Safari"], { stdio: "ignore" })
  } catch {}
  const end = Date.now() + 10000
  while (Date.now() < end && safariRunning()) await sleep(200)
  if (safariRunning()) {
    try {
      execFileSync("killall", ["-9", "Safari"], { stdio: "ignore" })
    } catch {}
    const killEnd = Date.now() + 3000
    while (Date.now() < killEnd && safariRunning()) await sleep(200)
  }
  await sleep(500)
  hasTab = false
}

async function closeTabs() {
  for (let tries = 0; tries < 2; tries++) {
    if (windowCount() === 0) {
      hasTab = false
      return
    }
    try {
      keys(["key:Escape", "sleep:200", "key:ctrl+w"])
    } catch {}
    const end = Date.now() + 4000
    while (Date.now() < end) {
      if (windowCount() === 0) {
        hasTab = false
        return
      }
      await sleep(150)
    }
  }
  console.log("Safari window didn't close after Cmd+W; restarting Safari")
  await quitSafari()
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
      osascript(`tell application "System Events" to tell process "Safari"
        set position of front window to {0, 25}
        set size of front window to {1400, 1000}
      end tell`)
      return
    } catch (error) {
      lastError = error
      await sleep(250)
    }
  }
  console.log("couldn't size the window:", String(lastError).split("\n")[0])
}

async function open(url: string) {
  if (hasTab || (windowCount() ?? 0) > 0) await closeTabs()
  nav++
  const st = statsFor(nav)
  const full = url.replace(/(#|$)/, `&nav=${nav}$1`)
  execFileSync("open", ["-a", "Safari", full], { timeout: 20000 })
  await waitForWindow()
  await sizeWindow()
  hasTab = true
  const openedAt = Date.now()
  const end = openedAt + (N <= 100000 ? 60000 : 300000)
  let lastError: unknown
  while (Date.now() < end) {
    try {
      if (
        await evaluate<boolean>(
          'document.documentElement.dataset.ready === "1" && document.visibilityState === "visible" && !!window.__test',
          3000,
        )
      )
        return
      lastError = undefined
    } catch (error) {
      lastError = error
    }
    if (st.html === 0 && st.polls === 0 && Date.now() - openedAt >= 25000) {
      throw new Error(
        `Safari opened a window but never requested the page in 25 s: ${full} (${formatNavStats(nav)})`,
      )
    }
    await sleep(250)
  }
  throw new Error(
    `the page didn't get ready: ${full} (${lastError ?? "not visible or still loading"}; ${formatNavStats(nav)})`,
  )
}

async function setup(id: string, entry: Result) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await open(scenarioUrl(id))
      if (id !== "deep") {
        await sleep(800)
        await evaluate("window.__test.state().pending")
      }
      console.log(`safari ${id} ready on attempt ${attempt}, nav ${nav}`)
      return
    } catch (error) {
      entry.setupErrors.push(String(error))
      capture(path.join(outDir, `${id}-setup-${attempt}.png`))
      console.log(`safari ${id} setup ${attempt} failed, nav ${nav}: ${error}`)
      if (attempt === 2) throw error
      await quitSafari()
    }
  }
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
  const waitFindField = `set afterRole to "unknown"
      repeat 20 times
        try
          set afterRole to role of (value of attribute "AXFocusedUIElement" of process "Safari")
          if afterRole is "AXTextField" then exit repeat
        end try
        delay 0.1
      end repeat
      delay 0.1`
  const hasType = actions.some((a) => a.startsWith("type:"))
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
    if (/^[a-z]$/.test(key)) {
      const stroke = `keystroke ${str(key)}${using}`
      return a === "key:ctrl+f" && hasType
        ? `${stroke}\n      ${waitFindField}\n      if afterRole is not "AXTextField" then set focusRole to focusRole & ", find field " & afterRole`
        : stroke
    }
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
        ${waitFindField}
        if afterRole is "AXTextField" then
          set focusRole to focusRole & ", refocused"
        else
          set focusRole to focusRole & ", refocus failed (" & afterRole & ")"
        end if
      end if
      ${lines.join("\n      ")}
      return focusRole
    end tell`,
  )
  return { at, focus }
}

async function watchReturn() {
  if (!process.env.SAFARI_RETURN) return
  let pid: string
  try {
    pid = osascript(
      'tell application "System Events" to get unix id of process "Safari"',
      2000,
    )
  } catch {
    return () => "unavailable"
  }
  const child = spawn(process.env.SAFARI_RETURN, [pid], {
    stdio: ["ignore", "pipe", "inherit"],
  })
  let output = ""
  const ready = new Promise<void>((resolve) => {
    child.stdout.on("data", (chunk) => {
      output += chunk
      if (output.includes("ready")) resolve()
    })
    child.once("error", () => resolve())
    child.once("close", () => resolve())
  })
  const timeout = setTimeout(() => child.kill(), 7000)
  child.once("close", () => clearTimeout(timeout))
  await ready
  return () => {
    child.kill()
    return output.startsWith("ready")
      ? output.slice(5).trim() || "not observed"
      : "unavailable"
  }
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
await quitSafari()

interface Result {
  setupErrors: string[]
  steps: {
    keys?: string[]
    at?: number
    focus?: string
    delivered?: string
    scrollTop?: number
    observations?: number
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
  const entry: Result = { setupErrors: [], steps: [] }
  results.scenarios[id] = entry
  const started = Date.now()
  try {
    await setup(id, entry)
    if (id === "deep") await sleep(4000)
    const script = scripts[id]
    for (let i = 0; i < script.length; i++) {
      const [actions, wait] = script[i]
      const delivery = actions.some((a) => a.endsWith("Return"))
        ? await watchReturn()
        : undefined
      const { at, focus } = keys(actions)
      const before = entry.steps.at(-1)
      console.log(
        `safari ${id} step ${i + 1}: sent ${actions.join(", ")} at ${at}, focus ${focus}, previous count ${before?.count ?? "-"}`,
      )
      await sleep(wait)
      const delivered = delivery?.()
      if (delivered)
        console.log(
          `safari ${id} step ${i + 1}: Return at Safari process: ${delivered}`,
        )
      await waitIdle()
      let bar = findBar()
      // Safari can drop the first letter typed into a find bar that just opened.
      const typed = actions.find((a) => a.startsWith("type:"))?.slice(5)
      const retyped = typed !== undefined && bar.query !== typed
      if (retyped) {
        console.log(
          `safari ${id} step ${i + 1}: field read "${bar.query}", retyping "${typed}"`,
        )
        keys(["key:ctrl+a", "type:" + typed])
        await sleep(wait)
        await waitIdle()
        bar = findBar()
        if (bar.query !== typed)
          throw new Error(
            `the find field reads "${bar.query}" after retyping "${typed}"`,
          )
      }
      const state = await evaluate<PageState>("window.__test.state()")
      const shot = capture(path.join(outDir, `${id}-${i}.png`))
      const o = state.obs[i]
      const step = {
        keys: actions,
        at,
        focus,
        delivered,
        scrollTop: state.scrollTop,
        observations: state.obs.length,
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
        `safari ${id} step ${i + 1}: expected ${step.expected} reached ${step.reached} (${step.via ?? "-"}${o && !o.inView ? ", off screen" : ""}); observations ${state.obs.length}, scrollTop ${state.scrollTop}; bar "${step.query}" ${step.count ?? "no count"}${step.expectedCount ? ", expected " + step.expectedCount : ""}${retyped ? "; retyped the query" : ""}`,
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

results.report = await evaluate<string>("window.__test.report()", 10000).catch(
  String,
)
fs.writeFileSync(
  path.join(outDir, "results.json"),
  JSON.stringify(results, null, 2),
)
server.close()
await quitSafari()
const retries = Object.values(results.scenarios).filter(
  (s) => s.setupErrors.length,
).length
const refocuses = Object.values(results.scenarios).filter((s) =>
  s.steps.some((st) => st.focus?.endsWith("refocused")),
).length
const retypes = Object.values(results.scenarios).filter((s) =>
  s.steps.some((st) => st.retyped),
).length
const failed = Object.entries(results.scenarios).filter(
  ([, s]) => s.verdict !== "pass",
)
console.log(
  `Safari ${version} at ${N} rows (${list} list${extra ? ", " + extra : ""}): ${names.length - failed.length}/${names.length} passed${failed.length ? "; not passed: " + failed.map(([k, s]) => k + "=" + s.verdict).join(", ") : ""}${retries ? `; retried setup in ${retries} scenario(s)` : ""}${refocuses ? `; refocused the find field in ${refocuses} scenario(s)` : ""}${retypes ? `; retyped the query in ${retypes} scenario(s)` : ""}`,
)
process.exitCode = failed.length ? 1 : 0
