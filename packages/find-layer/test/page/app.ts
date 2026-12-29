import { createTextLayer, supportsUntilFound } from "../../src/core/index.ts"
import { createAppSearch, createLocalSource } from "../../src/search/index.ts"
import { makeRows, plantedTokens } from "./data.ts"
import { traceSafari } from "./safari.ts"
import type { RevealDetail } from "find-layer"
import type { AppSearch, AppSearchState, LocalSource } from "find-layer/search"
import type { MountedList, MountList, RowBox } from "./src/shared.ts"

interface Scenario {
  title: string
  desc: string
  query: string
  count: string
  steps: [string, string?][]
  expected: number[]
  note?: string
  jumps?: boolean
  setup?: () => unknown
  actions?: Record<number, () => void>
}
interface Observation {
  row: number | undefined
  via: string
  inView: boolean
  misplaced: number
  ms: number
}
interface TraceEvent {
  kind: string
  t: number
  hidden?: string | null
  inRoot?: boolean
}
interface PlatformResult {
  name: string
  outcome: string
  spec: string
}
type JumpResult = Awaited<ReturnType<typeof jumpTest>>
type Verdict = ReturnType<typeof verdictOf>
interface Run {
  verdict: Verdict
  expected: number[]
  obs: Observation[]
  jumps?: JumpResult
  baselineJumps?: JumpResult
  browser: string
  selfScroll: boolean
  events?: TraceEvent[]
  at: string
}
interface RecordedBrowser {
  label: string
  results: Record<string, Record<string, Pick<Run, "verdict">>>
}
declare global {
  interface Window {
    __test: typeof testPage
    __recorded?: RecordedBrowser[]
  }
  interface Navigator {
    userAgentData?: unknown
  }
}

const params = new URLSearchParams(location.search)
// Plain-http origins have no navigator.userAgentData; noua=1 stands in for one.
if (params.get("noua") === "1") delete Navigator.prototype.userAgentData
const N = +(params.get("n") || 100000)
const ROW = +(params.get("row") || (N > 200000 ? 16 : 28))
const SELF_SCROLL = params.get("selfscroll") !== "0"
const TRACE = params.get("safari") === "1"
const SPLIT = params.get("split") === "all" ? "all" : "view"
const SCENARIO = params.get("scenario")
const HANDOFF = params.get("handoff") || "break"
// spacer=box brings back the zero-size inline-block spacer from before v4.
if (params.get("spacer") === "box")
  document.head.append(
    Object.assign(document.createElement("style"), {
      textContent: ".fl-sp{display:inline-block!important;width:0;height:0}",
    }),
  )
let appRange: Range | undefined
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const MOD = isMac ? "Cmd" : "Ctrl"
function storeKey(selfScroll: boolean) {
  return `find-layer-test:${N}:${LIST}:${ROW}:${SPLIT}:${HANDOFF}:${params.get("spacer") || ""}:${params.get("cells") || ""}:${params.get("searchable") || ""}:${params.get("heights") || ""}:${params.get("columns") || ""}:${TRACE ? "safari-v2" : "normal"}:${selfScroll}`
}
function pageUrl(
  scenario?: string | null,
  { n = N, trace = TRACE, selfScroll = SELF_SCROLL } = {},
) {
  const query = new URLSearchParams({ n: String(n) })
  if (scenario) query.set("scenario", scenario)
  for (const key of [
    "list",
    "row",
    "split",
    "ariahidden",
    "noua",
    "cells",
    "handoff",
    "spacer",
    "searchable",
    "heights",
    "columns",
  ])
    if (params.has(key)) query.set(key, params.get(key)!)
  if (!selfScroll) query.set("selfscroll", "0")
  if (trace) query.set("safari", "1")
  return "?" + query
}
document.documentElement.style.setProperty("--row", ROW + "px")
if (ROW < 20)
  document.documentElement.style.setProperty(
    "--font",
    Math.max(9, ROW - 5) + "px",
  )

interface Controls {
  "as-q": HTMLInputElement
  report: HTMLTextAreaElement
  trace: HTMLAnchorElement
  "toggle-scroll": HTMLAnchorElement
  back: HTMLAnchorElement
}
function $<K extends string>(id: K) {
  return document.getElementById(id) as K extends keyof Controls
    ? Controls[K]
    : HTMLElement
}
const fmt = (n?: number | null) =>
  n === undefined || n === null ? "—" : n.toLocaleString("en-US")
const frame = () =>
  new Promise<number>((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  )

function browserName() {
  const ua = navigator.userAgent
  const m =
    ua.match(/Firefox\/([\d.]+)/) ||
    ua.match(/Edg\/([\d.]+)/) ||
    ua.match(/Chrome\/([\d.]+)/) ||
    ua.match(/Version\/([\d.]+).*Safari/)
  const name = /Firefox/.test(ua)
    ? "Firefox"
    : /Edg\//.test(ua)
      ? "Edge"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari/.test(ua)
          ? "Safari"
          : "Unknown"
  return `${name} ${m ? m[1] : ""}`.trim()
}

// Data and planted words. Every word sits in rows the scenarios know.
const rows = makeRows(N)
const tokens = Object.fromEntries(
  plantedTokens(N).map((t) => [t.token, t.rows]),
)
const cellStartId = String(Math.floor(N * 0.6101))
  .padStart(7, "0")
  .slice(0, 6)
const Q = {
  cellstart: "inv-" + cellStartId,
  order: "mango" + "trio",
  drawn: "kiwi" + "fruit",
  deep: "zebra" + "crossing",
  edges: "papaya" + "edge",
  many: "ty" + "rell",
}
const cellStartRow = Number(cellStartId + "0") - 1
const [m1, m2, m3] = tokens[Q.order]
const isInFilter = (i: number) => i % 2 === 0 || tokens[Q.order].includes(i)
const placeInFilter = (row: number) =>
  rows.slice(0, row).filter((_, i) => isInFilter(i)).length

const SCENARIOS: Record<string, Scenario> = {
  order: {
    title: "Order, wrap and Shift+Enter",
    desc: "Three matches far apart, none drawn at load.",
    query: Q.order,
    count: "3",
    steps: [
      ["open"],
      ["next"],
      ["next"],
      ["next", "wraps to the first"],
      ["prev"],
      ["prev"],
    ],
    expected: [m1, m2, m3, m1, m3, m2],
  },
  drawn: {
    title: "A match already on screen",
    desc: "One match is drawn at load, one is far away. Each is counted once.",
    query: Q.drawn,
    count: "2",
    steps: [["open"], ["next"], ["next", "wraps"]],
    expected: [tokens[Q.drawn][0], tokens[Q.drawn][1], tokens[Q.drawn][0]],
  },
  edges: {
    title: "First and last rows",
    desc: "The list starts scrolled to the middle. Matches are in the first and last rows.",
    query: Q.edges,
    count: "2",
    setup: () => (scroller.scrollTop = scroller.scrollHeight / 2),
    steps: [["open"], ["next"], ["prev"]],
    expected: [0, N - 1, 0],
    note: "Firefox starts at the top here, as Chrome does. On a fully drawn page it starts below the view instead.",
  },
  mutate: {
    title: "Edits under an open find bar",
    desc: "With the bar open, the page removes the second match, then inserts a new first row with the word.",
    query: Q.order,
    count: "3, then 2, then 3. Chrome doesn't recount after edits on any page.",
    steps: [
      ["open"],
      ["wait", "the page removes the word from row " + fmt(m2)],
      ["next", "skips the removed match"],
      ["wait", "the page inserts a new row 0 with the word"],
      ["next", "goes to the new row"],
      ["next"],
    ],
    expected: [m1, m3, 0, m1 + 1],
    actions: {
      1: () => {
        rows[m2] = { ...rows[m2], note: "no fruit here" }
        redrawRow(m2)
        banner(`Removed the word from row ${fmt(m2)}. Press Enter.`)
      },
      2: () => {
        insertTop({
          id: "NEW-0000001",
          customer: "Fresh",
          note: Q.order + " fresh row",
        })
        banner("Inserted a new row 0 with the word. Press Enter twice.")
      },
    },
  },
  scrollaway: {
    title: "Scroll away, then Enter",
    desc: "After the first match, the page scrolls the list to 80%. Enter continues from the match, not from the view.",
    query: Q.order,
    count: "3",
    steps: [["open"], ["wait", "the page scrolls to 80%"], ["next"], ["next"]],
    expected: [m1, m2, m3],
    actions: {
      1: () => {
        scroller.scrollTop = scroller.scrollHeight * 0.8
        banner("Scrolled away to 80%. Press Enter twice.")
      },
    },
  },
  filter: {
    title: "Filter under an open find bar",
    desc: "After the second match, the page filters out every other row. Enter continues from the match, not from the first one.",
    query: Q.order,
    count: "3",
    steps: [
      ["open"],
      ["next"],
      ["wait", "the page filters the list"],
      ["next"],
      ["next", "wraps to the first"],
    ],
    expected: [m1, m2, placeInFilter(m3), placeInFilter(m1)],
    actions: {
      2: () => {
        observer.shift(placeInFilter(m2) - m2)
        const kept = rows.filter((_, i) => isInFilter(i))
        rows.length = 0
        for (const row of kept) rows.push(row)
        resetRows()
        banner("Filtered out every other row. Press Enter twice.")
      },
    },
  },
  hide: {
    title: "Hide a column under an open find bar",
    desc: "After the second match, the page hides the customer column. Enter continues from the match, not from the first one.",
    query: Q.order,
    count: "3",
    steps: [
      ["open"],
      ["next"],
      ["wait", "the page hides a column"],
      ["next"],
      ["next", "wraps to the first"],
    ],
    expected: [m1, m2, m3, m1],
    actions: {
      2: () => {
        isCustomerHidden = true
        columns = "130px minmax(0, 1fr)"
        layer.setColumns(columns)
        resetRows()
        banner("Hid the customer column. Press Enter twice.")
      },
    },
  },
  cellstart: {
    title: "Matches at the start of a row",
    desc: 'Ten matches, each the first characters of a row. Firefox\'s index once read "10 of 10" here.',
    query: Q.cellstart,
    count: "10, and the index starts at 1",
    steps: [["open"], ["next"], ["next"], ["prev"]],
    expected: [
      cellStartRow,
      cellStartRow + 1,
      cellStartRow + 2,
      cellStartRow + 1,
    ],
  },
  many: {
    title: "Thousands of matches",
    desc: "One row in eight matches. Stepping should work, and jumping around the list with the bar open should stay fast.",
    query: Q.many,
    count:
      fmt(Math.ceil((N - 7) / 8)) +
      " in Chrome; Firefox and Safari cap the count at 1,000",
    steps: [
      ["open"],
      ["next"],
      ["next"],
      ["prev"],
      ["prev"],
      ["jump", "With the find bar still open, press Jump test below"],
    ],
    expected: [7, 15, 23, 15, 7],
    jumps: true,
  },
  handoff: {
    title: "From app search to the find bar",
    desc: "The page's own search lands on the second match and selects it. The find bar then continues from there.",
    query: Q.order,
    count: "3",
    setup: async () => {
      const search = appSearch()
      await search.find(Q.order)
      await search.goTo(1)
      noteAppSelection()
    },
    steps: [
      ["open", "the bar starts at the selected match"],
      ["next"],
      ["next", "wraps"],
    ],
    expected: [m2, m3, m1],
  },
  deep: {
    title: "Deep link",
    desc: "A #:~:text= link to a row that isn't drawn opens the list at it.",
    query: Q.deep,
    count: "none; no find bar",
    steps: [["link"]],
    expected: [tokens[Q.deep][0]],
  },
}
const ORDER = Object.keys(SCENARIOS)

// The list: row chrome drawn behind, text in the find layer. With ?list=,
// a real virtualizer draws it through one of the adapters instead.
const LIST = params.get("list") || "own"
const IS_APP_TEXT = LIST.startsWith("app-")
const host = $("scroller")
const ARIA_HIDDEN =
  (params.get("ariahidden") ?? (/^(own|chat|app)/.test(LIST) ? "0" : "1")) ===
  "1"
// Uneven by default: even columns hide a WebKit layout that spaces cells with tab stops.
let columns = params.get("columns") ?? "130px 96px minmax(0, 1fr)"
// cells=1 puts each row in one cell, so the layer makes no cuts at all.
// heights=1 also gives rows their own heights, so hidden rows share parents as in a chat.
const VARIED = LIST === "own" && params.get("heights") === "1"
const ONE_CELL = VARIED || params.get("cells") === "1"
let isCustomerHidden = false
function getText(i: number) {
  const { id, customer, note } = rows[i]
  const cells = isCustomerHidden ? [id, note] : [id, customer, note]
  return ONE_CELL ? cells.join("  ") : cells
}
let offsets: number[] = []
function measureRows() {
  if (!VARIED) return
  offsets = [0]
  for (const { id } of rows)
    offsets.push(offsets.at(-1)! + ROW * (1 + (+id.slice(4) % 3)))
}
measureRows()
const rowStart = (i: number) => (VARIED ? offsets[i] : i * ROW)
const rowSize = (i: number) => (VARIED ? offsets[i + 1] - offsets[i] : ROW)
function rowAt(y: number) {
  if (!VARIED) return Math.floor(y / ROW)
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (offsets[middle + 1] > y) high = middle
    else low = middle + 1
  }
  return low
}
const events: TraceEvent[] = []
const tStart = performance.now()
const onReveal = (d: RevealDetail) =>
  log("onReveal", { row: d.row, group: d.groupStart })
const scrollToRow = SELF_SCROLL
  ? undefined
  : (row: number) => log("self-scroll-skipped", { row })
const t0 = performance.now()
let list: MountedList
if (LIST === "shadow" || LIST === "lit") {
  const wrapper = document.createElement("div")
  host.before(wrapper)
  const root = wrapper.attachShadow({ mode: "open" })
  // The scroller needs its height before the layer reads the viewport.
  const style = document.createElement("style")
  const sheet = document.querySelector<HTMLLinkElement>(
    'link[rel="stylesheet"]',
  )!.sheet!
  style.textContent = Array.from(sheet.cssRules, (rule) => rule.cssText).join(
    "\n",
  )
  root.append(style, host)
}
if (LIST === "own" || LIST === "shadow") {
  const track = host.querySelector<HTMLElement>("#track")!
  const deco = host.querySelector<HTMLElement>("#deco")!
  track.style.height = rowStart(rows.length) + "px"
  const layer = createTextLayer({
    container: track,
    scrollElement: host,
    count: rows.length,
    getText,
    ...(VARIED
      ? { getRowStart: rowStart, getRowSize: rowSize, groupSize: 1 }
      : { rowHeight: ROW, columns }),
    scrollToRow,
    split: SPLIT,
    onReveal,
    ariaHidden: ARIA_HIDDEN,
    searchable: params
      .get("searchable")
      ?.split(",")
      .map((c) => c === "1"),
  })
  const DOTS = [
    "#3b82f6",
    "#10b981",
    "#f59e0b",
    "#ef4444",
    "#8b5cf6",
    "#14b8a6",
    "#64748b",
    "#ec4899",
  ]
  const pool: HTMLElement[] = []
  const drawn = new Map<number, HTMLElement>()
  const render = () => {
    const a = Math.max(0, rowAt(host.scrollTop) - 4)
    const b = Math.min(
      rows.length - 1,
      rowAt(host.scrollTop + host.clientHeight) + 5,
    )
    for (const [i, el] of drawn)
      if (i < a || i > b) {
        drawn.delete(i)
        pool.push(el)
        el.hidden = true
      }
    for (let i = a; i <= b; i++) {
      if (drawn.has(i)) continue
      const el =
        pool.pop() ||
        deco.appendChild(
          Object.assign(document.createElement("div"), { className: "d" }),
        )
      el.hidden = false
      el.style.top = rowStart(i) + "px"
      el.style.height = rowSize(i) + "px"
      el.classList.toggle("odd", i % 2 === 1)
      el.style.setProperty("--dot", DOTS[i % DOTS.length])
      drawn.set(i, el)
    }
  }
  host.addEventListener("scroll", render, { passive: true })
  render()
  list = {
    scroller: host,
    layer,
    setCount() {
      track.style.height = rowStart(rows.length) + "px"
      for (const el of drawn.values()) {
        el.hidden = true
        pool.push(el)
      }
      drawn.clear()
      render()
    },
  }
} else {
  host.replaceChildren()
  const [framework, adapter] = LIST.split("-")
  const entries: Record<string, string> = {
    lit: "lit",
    chat: "chat-list",
    vue: "vue",
    svelte: "svelte",
    solid: adapter === "virtua" ? "solid-virtua" : "solid-tanstack",
    angular: "angular",
  }
  const entry = entries[framework]
  const bundle = `./${entry || "lists"}.js`
  const { mountList }: { mountList: MountList } = await import(bundle)
  list = await mountList(entry ? adapter : LIST, host, {
    count: rows.length,
    rows,
    getText,
    ROW,
    columns,
    onReveal,
    scrollToRow,
    split: SPLIT,
  })
}
const layer = list.layer
const scroller = list.scroller
const buildMs = Math.round(performance.now() - t0)

function insertTop(row: (typeof rows)[number]) {
  rows.unshift(row)
  measureRows()
  if (list.chat) list.chat.refresh()
  else {
    list.setCount(rows.length)
    layer.insert(0, 1)
  }
  observer.shift(1)
}

function redrawRow(i: number) {
  if (list.chat) list.chat.refresh()
  else layer.update(i)
}

function resetRows() {
  measureRows()
  list.setCount(rows.length)
  if (!list.chat) layer.reset(rows.length)
}

// Event log, for the report.
function log(kind: string, data: object = {}) {
  events.push({
    t: Math.round((performance.now() - tStart) * 10) / 10,
    kind,
    ...data,
  })
  if (events.length > 400) events.shift()
}
let findStarted = false
let findStartedAt = 0
const startFind = (why: string) => {
  if (!findStarted) {
    findStarted = true
    findStartedAt = performance.now()
    log("find-start", { why })
  }
}
addEventListener(
  "keydown",
  (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === "f" || e.key === "g"))
      startFind("key")
  },
  true,
)
addEventListener("blur", () => startFind("blur"))
layer.element.addEventListener(
  "beforematch",
  (event) => {
    const target = event.target as Element
    log("beforematch", {
      hidden: target.getAttribute("hidden"),
      // In Firefox the event names the element around the block's shadow root.
      inRoot: !!target.shadowRoot,
      composed: event.composed,
    })
    startFind("beforematch")
  },
  true,
)
document.addEventListener("selectionchange", () => {
  if (layer.rowOfSelection() !== undefined && !isAppSelection(getSelection()!))
    startFind("selection")
})
if (TRACE)
  traceSafari({ layer, scroller, rowHeight: ROW, log, selfScroll: SELF_SCROLL })

// What the page can see of the browser's current match.
function visibleRows() {
  const top = scroller.scrollTop
  const first = rowAt(top)
  return [
    rowStart(first) < top ? first + 1 : first,
    rowAt(top + scroller.clientHeight) - 1,
  ]
}
function rowsInView(): RowBox[] {
  if (list.chat) return list.chat.rowsInView()
  const [a, b] = visibleRows()
  const boxes = []
  for (let row = a - 1; row <= b + 1; row++) {
    const top = rowStart(row) - scroller.scrollTop
    boxes.push({ row, top, bottom: top + rowSize(row) })
  }
  return boxes
}
function rowInView(i: number) {
  if (list.chat) return list.chat.isWordInView(i, scenario.query)
  const [a, b] = visibleRows()
  if (LIST === "lit" && !scroller.querySelector(`[data-row="${i}"]`))
    return false
  if (VARIED && layer.rowOfSelection() === i && !isSelectionOnRow(i))
    return false
  if (IS_APP_TEXT && layer.rowOfSelection() === i && !isSelectionOnText())
    return false
  return i >= a && i <= b
}
// The highlighted word has to sit on its own row's box, not only on screen.
function isSelectionOnRow(i: number) {
  const word = getSelection()!.getRangeAt(0).getBoundingClientRect()
  const view = scroller.getBoundingClientRect().top + scroller.clientTop
  const top = view + rowStart(i) - scroller.scrollTop
  return (
    word.height > 0 &&
    word.top >= top - 1 &&
    word.bottom <= top + rowSize(i) + 1
  )
}
// Every planted word ends its cell, so the highlight has to end there too.
function isSelectionOnText() {
  const word = getSelection()!.getRangeAt(0).getBoundingClientRect()
  return Array.from(
    scroller.querySelectorAll("fl-text:not([inert])"),
    (text) => [text, text.getBoundingClientRect()] as const,
  ).some(
    ([text, box]) =>
      text.getAttribute("data-text")!.endsWith(scenario.query) &&
      Math.abs(box.right - word.right) < 1.5 &&
      Math.abs(box.top + box.bottom - word.top - word.bottom) < 4,
  )
}
// In Firefox the blocks sit in shadow roots.
function shownBlocks(root: ParentNode): Element[] {
  return Array.from(
    root.querySelectorAll(".fl-group:not([hidden],.fl-ruler)"),
  ).flatMap((el) => (el.shadowRoot ? shownBlocks(el.shadowRoot) : el))
}
// Compares where the text of each cell in view starts with its column's edge.
// Safari spaces found rows evenly in lists of more than 100,000 cells.
function misplacedCells() {
  if (
    ONE_CELL ||
    IS_APP_TEXT ||
    LIST.startsWith("chat") ||
    params.has("searchable")
  )
    return []
  const isSafari = /^((?!Chrom).)*Safari/.test(navigator.userAgent)
  if (isSafari && SPLIT === "view" && N * 3 > 100_000) return []
  const grid = document.createElement("div")
  grid.style.cssText = `position:absolute;inset:0 0 auto;display:grid;grid-template-columns:${columns}`
  grid.append(...[0, 1, 2].map(() => document.createElement("i")))
  layer.element.append(grid)
  const edges = Array.from(grid.children, (c) => c.getBoundingClientRect().left)
  grid.remove()
  const [first, last] = visibleRows()
  const range = document.createRange()
  const misplaced: { row: number; cell: number; by: number }[] = []
  for (const group of shownBlocks(layer.element)) {
    // The first row of a grid block starts with a break too.
    const isGrid = group.classList.contains("fl-grid")
    let row = layer.rowOf(group.firstChild!)! - (isGrid ? 1 : 0)
    let cell = 0
    let isStart = true
    const walker = document.createTreeWalker(group, NodeFilter.SHOW_TEXT)
    while (walker.nextNode() && row <= last) {
      const text = walker.currentNode as Text
      for (let k = 0; k < text.length; k++) {
        let c = text.data[k]
        if (c === "\x85" || (isGrid && c === "\n")) {
          c = text.data[k + 1] === "\x80" ? "\n" : "\t"
          k += 2
        }
        if (c === "\n" || c === "\t") {
          if (c === "\n") row++
          cell = c === "\n" ? 0 : cell + 1
          isStart = true
        } else if (isStart) {
          isStart = false
          if (row < first || row > last) continue
          range.setStart(text, k)
          range.setEnd(text, k + 1)
          const by = range.getBoundingClientRect().left - edges[cell]
          if (Math.abs(by) > 1.5)
            misplaced.push({ row, cell, by: Math.round(by) })
        }
      }
    }
  }
  return misplaced
}
function lineOf(i: number) {
  const r = rows[i]
  return (r.id + "\t" + r.customer + "\t" + r.note).toLowerCase()
}
function isAppSelection(sel: Selection) {
  if (!appRange || !sel.rangeCount) return false
  const r = sel.getRangeAt(0)
  return (
    r.startContainer === appRange.startContainer &&
    r.startOffset === appRange.startOffset &&
    r.endOffset === appRange.endOffset
  )
}
function currentMatch(query: string) {
  const sel = getSelection()!
  if (
    sel.rangeCount &&
    sel.toString().toLowerCase() === query &&
    !isAppSelection(sel)
  ) {
    const row = layer.rowOfSelection()
    if (row !== undefined) return { row, via: "selection" }
  }
  // Safari counts from the tab before an app's match until Find selects a word.
  if (/^\s+$/.test(sel.toString())) return { row: undefined, via: "none" }
  const [a, b] = visibleRows()
  const hits = []
  if (list.chat) {
    for (const { row } of list.chat.rowsInView())
      if (list.chat.isWordInView(row, query)) hits.push(row)
  } else
    for (let i = Math.max(0, a); i <= Math.min(rows.length - 1, b); i++)
      if (lineOf(i).includes(query)) hits.push(i)
  if (hits.length === 1) return { row: hits[0], via: "view" }
  return { row: undefined, via: hits.length ? "ambiguous" : "none" }
}

const observer = {
  obs: [] as Observation[],
  candidate: undefined as number | undefined,
  candidateAt: 0,
  last: undefined as number | undefined,
  ambiguousSeen: false,
  shift(d: number) {
    if (this.last !== undefined) this.last += d
    if (this.candidate !== undefined) this.candidate += d
  },
  tick(scenario: Scenario) {
    if (!findStarted) return
    const cur = currentMatch(scenario.query)
    if (cur.via === "ambiguous") this.ambiguousSeen = true
    if (cur.row === undefined) return
    const t = performance.now()
    if (cur.row !== this.candidate) {
      this.candidate = cur.row
      this.candidateAt = t
      return
    }
    if (t - this.candidateAt < 250 || cur.row === this.last) return
    this.record(cur.row, cur.via)
  },
  record(row: number | undefined, via: string, index?: number) {
    index ??= this.obs.length
    this.last = row
    this.candidate = row
    while (this.obs.length < index)
      this.obs.push({
        row: undefined,
        via: "missed",
        inView: false,
        misplaced: 0,
        ms: 0,
      })
    this.obs[index] = {
      row,
      via,
      inView: row !== undefined && rowInView(row),
      misplaced: misplacedCells().length,
      ms: Math.round(performance.now() - (findStartedAt || tStart)),
    }
    log("observed", { row, via })
    onObservation()
  },
}

// Scenario runner.
const scenario = SCENARIOS[SCENARIO ?? ""]
let finished = false
let jumpResult: JumpResult | undefined
let baselineJumps: JumpResult | undefined
const pendingActions = new Set<number>()

function stepVerdicts(s: Scenario, obs: Observation[]) {
  return s.expected.map((want, i) => {
    const o = obs[i]
    if (!o)
      return finished
        ? observer.ambiguousSeen && !hasSelectionFind()
          ? "eye"
          : "fail"
        : "wait"
    return o.row === want && o.inView && !o.misplaced ? "pass" : "fail"
  })
}
function hasSelectionFind() {
  return observer.obs.some((o) => o.via === "selection")
}
function verdictOf(s: Scenario, obs: Observation[], jumps?: JumpResult) {
  const steps = stepVerdicts(s, obs)
  if (steps.includes("fail")) return "fail"
  if (s.jumps && jumps && jumps.median > 250) return "fail"
  if (steps.includes("wait") || (s.jumps && !jumps && !finished)) return "wait"
  if (steps.includes("eye")) return "eye"
  return "pass"
}
const LABEL = {
  pass: "Pass",
  fail: "Fail",
  wait: "Waiting",
  eye: "Check by eye",
  none: "Not run",
}

function onObservation() {
  const k = observer.obs.length
  const action = scenario.actions?.[k]
  if (action) {
    pendingActions.add(k)
    setTimeout(() => {
      action()
      pendingActions.delete(k)
      renderCurrent()
    }, 1500)
  }
  if (k >= scenario.expected.length && (!scenario.jumps || jumpResult)) finish()
  renderCurrent()
}

function finish() {
  if (finished) return
  finished = true
  save()
  renderCurrent()
  renderResults()
}

function save() {
  const all = load()
  all[SCENARIO!] = {
    verdict: verdictOf(scenario, observer.obs, jumpResult),
    expected: scenario.expected,
    obs: observer.obs,
    jumps: jumpResult,
    baselineJumps,
    browser: browserName(),
    selfScroll: SELF_SCROLL,
    events: TRACE ? events.slice() : undefined,
    at: new Date().toISOString(),
  }
  try {
    localStorage.setItem(storeKey(SELF_SCROLL), JSON.stringify(all))
  } catch {}
}
function load(selfScroll = SELF_SCROLL): Record<string, Run> {
  try {
    return JSON.parse(localStorage.getItem(storeKey(selfScroll)) || "{}")
  } catch {
    return {}
  }
}

async function jumpTest(shift = 0) {
  const out = []
  for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
    const t = performance.now()
    scroller.scrollTop = scroller.scrollHeight * (f + shift)
    await frame()
    out.push(Math.round(performance.now() - t))
  }
  const sorted = [...out].sort((a, b) => a - b)
  return { jumps: out, median: sorted[2], max: sorted[4] }
}

function tokenCanvas(text: string) {
  const c = document.createElement("canvas")
  c.className = "tok"
  c.dataset.t = text
  const ratio = devicePixelRatio || 1
  const ctx = c.getContext("2d")!
  const font = "13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
  ctx.font = font
  const w = Math.ceil(ctx.measureText(text).width) + 12
  c.width = w * ratio
  c.height = 20 * ratio
  c.style.width = w + "px"
  c.style.height = "20px"
  c.setAttribute(
    "aria-label",
    "the word to type, letter by letter: " + text.split("").join(" "),
  )
  const dark = matchMedia("(prefers-color-scheme: dark)").matches
  ctx.scale(ratio, ratio)
  ctx.fillStyle = dark ? "#2d2c29" : "#ebeae4"
  ctx.fillRect(0, 0, w, 20)
  ctx.fillStyle = dark ? "#ecebe7" : "#1b1b1a"
  ctx.font = font
  ctx.textBaseline = "middle"
  ctx.fillText(text, 6, 10.5)
  return c
}
const kbd = (k: string) =>
  Object.assign(document.createElement("kbd"), { textContent: k })

function stepItem(kind: string, note: string | undefined, s: Scenario) {
  const li = document.createElement("li")
  const add = (...parts: (string | Node)[]) => li.append(...parts)
  if (kind === "open")
    add("Press ", kbd(MOD + "+F"), " and type ", tokenCanvas(s.query), ".")
  else if (kind === "type") return null
  else if (kind === "next")
    add("Press ", kbd("Enter"), " (or ", kbd(MOD + "+G"), ")")
  else if (kind === "prev")
    add("Press ", kbd("Shift+Enter"), " (or ", kbd(MOD + "+Shift+G"), ")")
  else if (kind === "wait") add("Wait 2 seconds: ")
  else if (kind === "jump") add("")
  else if (kind === "link") {
    const a = document.createElement("a")
    a.href =
      pageUrl("deep") +
      (params.has("open") ? "" : "&open=1") +
      "#:~:text=" +
      s.query
    a.textContent = "Open this page with a deep link"
    add(a, " to the row's word, then wait.")
  }
  if (note && kind !== "link")
    add(kind === "wait" || kind === "jump" ? note + "." : " — " + note + ".")
  return li
}

function reachedRow(o: Observation) {
  return (
    fmt(o.row) +
    (o.inView ? "" : " (off screen)") +
    (o.misplaced ? ` (${o.misplaced} cells out of place)` : "")
  )
}

function renderCurrent() {
  if (!scenario) return
  $("current").hidden = false
  $("cur-title").textContent = scenario.title
  const v = verdictOf(scenario, observer.obs, jumpResult)
  const badge = $("cur-verdict")
  badge.className = "badge " + v
  badge.textContent = LABEL[v]
  const steps = $("cur-steps")
  if (!steps.childElementCount) {
    for (const [kind, note] of scenario.steps) {
      const li = stepItem(kind, note, scenario)
      if (li) steps.append(li)
    }
    const li = document.createElement("li")
    li.append("Expected count in the find bar: " + scenario.count + ".")
    steps.append(li)
    if (scenario.note) $("cur-how").textContent = scenario.note
  }
  const verdicts = stepVerdicts(scenario, observer.obs)
  const body = $("cur-obs")
  body.textContent = ""
  scenario.expected.forEach((want, i) => {
    const o = observer.obs[i]
    const tr = document.createElement("tr")
    const reached = o ? reachedRow(o) : "—"
    tr.innerHTML = `<td class="num">${i + 1}</td><td class="num">${fmt(want)}</td><td class="num">${reached}</td><td><span class="badge ${verdicts[i]}">${LABEL[verdicts[i]]}</span></td>`
    body.append(tr)
  })
  const extra = $("cur-extra")
  if (scenario.jumps && !extra.childElementCount) {
    const btn = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: "Jump test",
    })
    const out = document.createElement("p")
    out.className = "small jumps"
    out.id = "jump-out"
    btn.addEventListener("click", async () => {
      btn.disabled = true
      jumpResult = await jumpTest(0.02)
      log("jumps", jumpResult)
      btn.disabled = false
      if (observer.obs.length >= scenario.expected.length) finish()
      renderCurrent()
    })
    extra.append(btn, out)
  }
  if (scenario.jumps) {
    const out = $("jump-out")
    out.textContent = `Jumps before the search: ${baselineJumps ? baselineJumps.jumps.join(", ") + " ms" : "measuring…"}. With the find bar open: ${jumpResult ? jumpResult.jumps.join(", ") + " ms (median " + jumpResult.median + " ms; pass under 250 ms)" : "not yet"}.`
  }
}

function renderResults() {
  const mine = load()
  const recorded = window.__recorded || []
  const cols = [
    ...recorded.map((r) => r.label),
    browserName() + " (this browser)",
  ]
  $("res-head").innerHTML =
    "<tr><th>Scenario</th>" +
    cols.map((c) => `<th>${c}</th>`).join("") +
    "</tr>"
  const body = $("res-body")
  body.textContent = ""
  for (const id of ORDER) {
    const s = SCENARIOS[id]
    const tr = document.createElement("tr")
    const name = document.createElement("td")
    const a = document.createElement("a")
    a.href = pageUrl(id)
    a.textContent = s.title
    const d = document.createElement("span")
    d.className = "desc"
    d.textContent = s.desc
    name.append(a, d)
    tr.append(name)
    for (const r of recorded)
      tr.append(
        cell(r.results?.[LIST === "own" ? N : `${N}:${LIST}`]?.[id]?.verdict),
      )
    tr.append(cell(mine[id]?.verdict))
    body.append(tr)
  }
}
function cell(v?: Verdict) {
  const td = document.createElement("td")
  const b = document.createElement("span")
  b.className = "badge " + (v || "none")
  b.textContent = LABEL[v || "none"]
  td.append(b)
  return td
}

let bannerTimer: ReturnType<typeof setTimeout> | undefined
function banner(text: string) {
  const el = $("banner")
  el.textContent = text
  el.hidden = false
  clearTimeout(bannerTimer)
  bannerTimer = setTimeout(() => (el.hidden = true), 6000)
}

// Platform checks: what each DOM change does to a live range on a selected word.
function platformChecks() {
  const results: PlatformResult[] = []
  const host = document.createElement("div")
  host.style.cssText = "position:absolute;left:-9999px;top:0"
  document.body.append(host)
  const trial = (
    name: string,
    change: (args: {
      a: HTMLParagraphElement
      b: HTMLParagraphElement
      text: Text
    }) => void,
    spec: string,
  ) => {
    const a = document.createElement("p")
    const b = document.createElement("p")
    host.replaceChildren(a, b)
    const text = document.createTextNode("one sample two")
    a.append(text)
    const range = document.createRange()
    range.setStart(text, 4)
    range.setEnd(text, 10)
    let outcome
    try {
      change({ a, b, text })
      outcome =
        !range.collapsed && range.toString() === "sample" ? "kept" : "collapsed"
    } catch {
      outcome = "unsupported"
    }
    results.push({ name, outcome, spec })
  }
  results.push({
    name: 'hidden="until-found" and beforematch',
    outcome: supportsUntilFound() ? "supported" : "missing",
    spec: "supported",
  })
  const searchText = CSS.supports?.("selector(::search-text)")
  results.push({
    name: "::search-text",
    outcome: searchText ? "supported" : "missing",
    spec: "supported",
  })
  trial(
    "moveBefore() the text node",
    ({ b, text }) =>
      (
        b as HTMLParagraphElement & {
          moveBefore(node: Node, before: Node | null): void
        }
      ).moveBefore(text, null),
    "collapsed",
  )
  trial(
    "append() the text node elsewhere",
    ({ b, text }) => b.append(text),
    "collapsed",
  )
  trial("splitText() before the word", ({ text }) => text.splitText(2), "kept")
  trial(
    "splitText() at the word, element between",
    ({ a, text }) =>
      a.insertBefore(document.createElement("b"), text.splitText(4)),
    "kept",
  )
  trial(
    "split, then normalize()",
    ({ a, text }) => {
      text.splitText(4)
      a.normalize()
    },
    "kept",
  )
  trial(
    "replaceData() before the word",
    ({ text }) => text.replaceData(0, 3, "ONE"),
    "kept",
  )
  trial(
    "textContent = the same text",
    ({ a, text }) => (a.textContent = text.data),
    "collapsed",
  )
  host.remove()
  return results
}

function renderPlatform(results: PlatformResult[]) {
  const body = $("platform")
  body.textContent = ""
  for (const r of results) {
    const tr = document.createElement("tr")
    const good = r.outcome === "supported" || r.outcome === "kept"
    const note =
      r.spec && r.outcome !== r.spec && r.outcome !== "unsupported"
        ? " (spec: " + r.spec + ")"
        : ""
    tr.innerHTML = `<td>${r.name}</td><td><span class="badge ${good ? "pass" : r.outcome === "collapsed" ? "eye" : "fail"}">${r.outcome}</span>${note}</td>`
    body.append(tr)
  }
}

function report() {
  const mine = load()
  const lines = [
    `## find-layer test: ${browserName()}`,
    "",
    `- User agent: \`${navigator.userAgent}\``,
    `- Rows: ${fmt(N)}, row height ${ROW} px, list: ${LIST}, layer built in ${buildMs} ms`,
    `- \`until-found\`: ${supportsUntilFound() ? "supported" : "missing"}; self-scroll ${SELF_SCROLL ? "on" : "off"}`,
    `- Page: ${location.origin + location.pathname + pageUrl(SCENARIO)}`,
    "",
    "| Scenario | Result | Expected rows | Reached rows |",
    "|---|---|---|---|",
  ]
  for (const id of ORDER) {
    const r = mine[id]
    const s = SCENARIOS[id]
    const reached = r
      ? r.obs
          .map((o) => reachedRow(o) + (o.via === "view" ? "*" : ""))
          .join(" → ")
      : ""
    lines.push(
      `| ${s.title} | ${r ? LABEL[r.verdict] : "Not run"} | ${s.expected.map(fmt).join(" → ")} | ${reached} |`,
    )
  }
  lines.push(
    "",
    "\\* read from the only on-screen row with the query; others read from the selection.",
  )
  const many = mine.many
  if (many?.jumps)
    lines.push(
      "",
      `Jumps with ${SCENARIOS.many.count.split(" ")[0]} matches open: ${many.jumps.jumps.join(", ")} ms; before the search: ${many.baselineJumps?.jumps.join(", ") ?? "?"} ms.`,
    )
  lines.push("", "### Platform checks", "", "| Check | Result |", "|---|---|")
  for (const r of platform) lines.push(`| ${r.name} | ${r.outcome} |`)
  const raw = {
    results: mine,
    events: TRACE ? events : events.slice(-120),
    otherSelfScroll: TRACE ? load(!SELF_SCROLL) : undefined,
  }
  if (TRACE) {
    lines.push(
      "",
      "### Safari diagnostics",
      "",
      "Times are milliseconds from list setup. Each saved run includes its own events. Native find keys and bar counts may be invisible to the page.",
    )
    for (const selfScroll of [true, false]) {
      const run = load(selfScroll).order
      lines.push(
        `- Order with self-scroll ${selfScroll ? "on" : "off"} — ${run ? LABEL[run.verdict] + " · " + run.obs.map((o) => fmt(o.row) + (o.inView ? "" : " off screen")).join(" → ") : "Not run"}`,
      )
    }
  }
  lines.push(
    "",
    "<details><summary>Raw results</summary>",
    "",
    "```json",
    JSON.stringify(raw, null, 1),
    "```",
    "</details>",
  )
  return lines.join("\n")
}

// Page chrome.
$("ua").textContent = browserName()
$("rows").textContent =
  `${fmt(N)} rows, ${LIST === "own" ? "built" : LIST + " list built"} in ${buildMs} ms`
$("support").textContent = layer.reachesHiddenRows
  ? "find reaches undrawn rows here"
  : 'this browser lacks hidden="until-found", so find sees only drawn rows'
for (const a of document.querySelectorAll<HTMLAnchorElement>(".sizes a")) {
  if (Number(a.dataset.n) === N) a.setAttribute("aria-current", "page")
  a.href = pageUrl(SCENARIO, { n: Number(a.dataset.n ?? N) })
}
$("trace").href = pageUrl(SCENARIO, { trace: !TRACE })
if (TRACE) {
  $("trace").textContent = "Stop diagnostics"
  $("trace-info").hidden = false
  $("trace-info").textContent =
    `Safari diagnostics on · Self-scroll ${SELF_SCROLL ? "on" : "off"} · Split ${SPLIT}. Finish each scenario to save its event log, then use Show report.`
}
if (TRACE || !SELF_SCROLL) {
  $("toggle-scroll").hidden = false
  $("toggle-scroll").textContent =
    `Turn self-scroll ${SELF_SCROLL ? "off" : "on"}`
  $("toggle-scroll").href = pageUrl(SCENARIO, { selfScroll: !SELF_SCROLL })
}
$("show-report").addEventListener("click", () => {
  const el = $("report")
  el.hidden = false
  el.value = report()
  el.focus()
  el.select()
})
$("clear").addEventListener("click", () => {
  try {
    localStorage.removeItem(storeKey(SELF_SCROLL))
    if (TRACE) localStorage.removeItem(storeKey(!SELF_SCROLL))
  } catch {}
  $("report").hidden = true
  $("report").value = ""
  renderResults()
})
$("finish").addEventListener("click", finish)
$("back").href = pageUrl()

const platform = platformChecks()
renderPlatform(platform)
try {
  const res = await fetch("recorded.json", { cache: "no-store" })
  if (res.ok) window.__recorded = await res.json()
} catch {}
renderResults()

// App search: the page's own search over every row, in a worker.
let search: AppSearch | undefined
let source: LocalSource
let sourceMs: number | undefined
function appSearch() {
  if (search) return search
  const t = performance.now()
  source = createLocalSource({
    count: rows.length,
    getText: list.chat?.getText ?? getText,
  })
  sourceMs = Math.round(performance.now() - t)
  let countStart = 0
  search = createAppSearch({
    source,
    layer,
    scrollToRow: (i) => {
      if (list.chat) return list.chat.scrollToRow(i)
      const view = scroller.clientHeight
      scroller.scrollTop = rowStart(i) - (view - rowSize(i)) / 2
    },
    onChange: (st) => {
      if (!st.done && st.scanned === 0) countStart = performance.now()
      if (st.done && st.query && countStart) {
        lastCountMs = Math.round(performance.now() - countStart)
        countStart = 0
      }
      renderAppSearch(st)
    },
  })
  // handoff=caret and handoff=full bring back what Safari got in the v3 and v2 runs.
  if (HANDOFF === "caret" || HANDOFF === "full")
    document.addEventListener(
      "keydown",
      (e) => {
        const m = search!.state.match
        if (!m || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "f")
          return
        const range = layer.select(m.row, m.cell, m.start, m.end)
        if (range && HANDOFF === "caret")
          getSelection()!.collapse(range.startContainer, range.startOffset)
        log("handoff", { variant: HANDOFF })
      },
      true,
    )
  return search
}
// The page's own selection isn't a find match, so the observer skips it.
function noteAppSelection() {
  const sel = getSelection()!
  appRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : undefined
  if (!appRange || scroller.scrollWidth <= scroller.clientWidth) return
  const match = appRange.getBoundingClientRect()
  const left = scroller.getBoundingClientRect().left + scroller.clientLeft
  const right = left + scroller.clientWidth
  if (match.right > right) scroller.scrollLeft += match.right - right + 8
  else if (match.left < left) scroller.scrollLeft += match.left - left - 8
}
let lastCountMs: number | undefined
function renderAppSearch(st?: AppSearchState) {
  let text
  if (!st?.query)
    text =
      "Searches every row in a worker. Typing here never shows up in the find bar's count: the field is the only place the words are."
  else if (st.stale)
    text = `${fmt(st.count)} matches. The data changed. Recounting…`
  else if (!st.done)
    text = `Counting… ${fmt(st.count)} so far, ${Math.round((100 * st.scanned) / Math.max(1, st.total))}% of rows`
  else
    text =
      `${fmt(st.count)} matches, counted in ${lastCountMs} ms` +
      (st.index >= 0
        ? ` · match ${fmt(st.index + 1)} of ${fmt(st.count)} in row ${fmt(st.match?.row)}`
        : "")
  $("as-status").textContent = text
  $("as-time").textContent =
    sourceMs === undefined ? "" : `Rows sent to the worker in ${sourceMs} ms.`
}
$("as-form").addEventListener("submit", async (e) => {
  e.preventDefault()
  const s = appSearch()
  if (s.state.query !== $("as-q").value) await s.find($("as-q").value)
  await s.next()
  noteAppSelection()
})
$("as-q").addEventListener("input", () => appSearch().find($("as-q").value))
$("as-prev").addEventListener("click", () =>
  appSearch().prev().then(noteAppSelection),
)
$("as-edit").addEventListener("click", () => {
  const s = appSearch()
  const row = s.state.match?.row
  if (row === undefined) return
  rows[row] = {
    ...rows[row],
    note:
      "edited " +
      rows[row].note
        .split(" ")
        .filter((w) => !w.toLowerCase().includes(s.state.query.toLowerCase()))
        .join(" "),
  }
  redrawRow(row)
  source.update(row)
  s.invalidate()
})
$("as-link").addEventListener("click", async () => {
  const p = new URLSearchParams(location.search)
  for (const [k, v] of appSearch().toParams()) p.set(k, v)
  const url = location.pathname + "?" + p
  history.replaceState(null, "", url)
  try {
    await navigator.clipboard.writeText(location.href)
  } catch {}
  $("as-status").textContent += " · Link copied"
})
renderAppSearch()
const initialQuery = params.get("find")
if (initialQuery) {
  const s = appSearch()
  $("as-q").value = initialQuery
  await s.find(initialQuery)
  await s.goTo(Math.max(0, +(params.get("match") || 1) - 1))
  noteAppSelection()
}

if (scenario) {
  await scenario.setup?.()
  if (scenario.jumps) {
    baselineJumps = await jumpTest()
    scroller.scrollTop = 0
    await frame()
  }
  renderCurrent()
  setInterval(() => {
    if (!finished) observer.tick(scenario)
  }, 100)
}

const testPage = {
  N,
  ROW,
  SELF_SCROLL,
  events,
  LIST,
  scroller,
  scenario: SCENARIO,
  layer,
  rows,
  rowsInView,
  state: () => ({
    obs: observer.obs,
    expected: scenario?.expected,
    verdict: scenario
      ? verdictOf(scenario, observer.obs, jumpResult)
      : undefined,
    pending: pendingActions.size,
    finished,
    findStarted,
    jumps: jumpResult,
    baselineJumps,
    selection: getSelection()!.toString().slice(0, 40),
    scrollTop: scroller.scrollTop,
  }),
  observe: (row: number | undefined, via: string, index: number) =>
    observer.record(row, via, index),
  appSearch,
  misplacedCells,
  appSearchStats: () => ({ sourceMs }),
  finish,
  jumpTest: async () => {
    jumpResult = await jumpTest(0.02)
    renderCurrent()
    if (observer.obs.length >= scenario.expected.length) finish()
    return jumpResult
  },
  report,
  platform,
  results: load,
}
window.__test = testPage
document.documentElement.dataset.ready = "1"
