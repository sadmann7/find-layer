import {
  createTextLayer,
  type TextLayer,
  type TextLayerOptions,
} from "../../src/core/index.ts"

interface Row {
  id: number
  cells: string[]
}
export type Mode =
  | "reset"
  | "small"
  | "known"
  | "caret"
  | "view"
  | "viewkeys"
  | "all"
  | "allkeys"
  | "edits"
  | "select"

const params = new URLSearchParams(location.search)
const n = Number(params.get("n") ?? 5000)
const isPlain = params.get("kind") === "plain"
const mode = (params.get("mode") ?? "reset") as Mode
const termColumn = Number(params.get("column") ?? 0)
const HEIGHT = 28
const VIEW = 560

const hasTerm = (id: number) => id % 10 === 3
const allRows: Row[] = Array.from({ length: n }, (_, id) => ({
  id,
  cells: [`Order ${id}`, `City ${id % 7}`, `Note ${(id * 37) % n}`].map(
    (cell, c) =>
      c === termColumn ? `${cell} ${hasTerm(id) ? "marigold" : "plain"}` : cell,
  ),
}))
const WIDTHS = ["240px", "170px", "1fr"]

let rows = allRows
let order = [0, 1, 2]
const textOf = (row: Row) => order.map((c) => row.cells[c])

const filters: Record<string, (id: number) => boolean> = {
  filter: (id) => id % 4 < 2 || hasTerm(id),
  thin: (id) => id % 100 === 3 || id % 100 === 50,
}
const orders: Record<string, number[]> = {
  hide: [0, 2],
  move: [1, 0, 2],
  "move-first-last": [1, 2, 0],
}

const scroller = document.querySelector<HTMLElement>("#scroller")!
let layer: TextLayer | undefined
let track: HTMLElement
const trs = new Map<number, HTMLElement>()
const drawn = new Map<number, HTMLElement>()

function makeRow(row: Row) {
  const tr = document.createElement("tr")
  tr.dataset.id = `${row.id}`
  for (const c of order) {
    const td = document.createElement("td")
    td.dataset.c = `${c}`
    td.textContent = row.cells[c]
    tr.append(td)
  }
  trs.set(row.id, tr)
  return tr
}

function draw() {
  const first = Math.max(0, Math.floor(scroller.scrollTop / HEIGHT) - 3)
  const last = Math.min(rows.length - 1, first + VIEW / HEIGHT + 6)
  for (const [i, el] of drawn)
    if (i < first || i > last || el.dataset.id !== `${rows[i].id}`) {
      el.remove()
      drawn.delete(i)
    }
  for (let i = first; i <= last; i++) {
    if (drawn.has(i)) continue
    const el = document.createElement("div")
    el.className = "row"
    el.dataset.id = `${rows[i].id}`
    el.style.top = `${i * HEIGHT}px`
    track.append(el)
    drawn.set(i, el)
  }
}

if (isPlain) {
  const table = document.createElement("table")
  track = document.createElement("tbody")
  track.append(...rows.map(makeRow))
  table.append(track)
  scroller.append(table)
} else {
  track = document.createElement("div")
  track.style.cssText = `position:relative;height:${n * HEIGHT}px`
  scroller.append(track)
  scroller.addEventListener("scroll", draw)
  const options: TextLayerOptions = {
    container: track,
    scrollElement: scroller,
    count: n,
    rowHeight: HEIGHT,
    columns: WIDTHS.join(" "),
    getText: (i) => textOf(rows[i]),
    ariaHidden: params.has("ariahidden"),
  }
  layer = createTextLayer(options)
  draw()
}

function changeTable(before: Row[], isColumns: boolean) {
  if (isColumns) {
    for (const tr of trs.values()) {
      const cells = Array.from(tr.children) as HTMLElement[]
      const at = (c: number) => cells.find((el) => el.dataset.c === `${c}`)!
      if (order.length < cells.length) at(1).remove()
      else if (order[0] === 1 && order[1] === 0) tr.prepend(at(1))
      else tr.append(at(0))
    }
    return
  }
  const kept = new Set(rows.map(({ id }) => id))
  for (const { id } of before)
    if (!kept.has(id)) {
      trs.get(id)!.remove()
      trs.delete(id)
    }
  if (rows.length === before.length)
    return track.append(...rows.map(({ id }) => trs.get(id)!))
  let next: Element | null = null
  for (const row of rows.toReversed()) {
    const tr: HTMLElement = trs.get(row.id) ?? makeRow(row)
    if (!tr.isConnected) track.insertBefore(tr, next)
    next = tr
  }
}

// What an app can do today: one public edit per changed run of rows.
function editEach(before: Row[], isColumns: boolean) {
  const target = rows
  if (isColumns) {
    for (let i = 0; i < target.length; i++) layer!.update(i)
    return
  }
  const isAdding = target.length > before.length
  const long = isAdding ? target : before
  const kept = new Set((isAdding ? before : target).map(({ id }) => id))
  const current = [...before]
  rows = current
  for (let end = long.length; end > 0; end--) {
    if (kept.has(long[end - 1].id)) continue
    let start = end - 1
    while (start && !kept.has(long[start - 1].id)) start--
    if (!isAdding) {
      current.splice(start, end - start)
      layer!.remove(start, end - start)
    }
    end = start + 1
  }
  if (isAdding)
    for (let start = 0; start < long.length; start++) {
      let end = start
      while (end < long.length && !kept.has(long[end].id)) end++
      if (end === start) continue
      current.splice(start, 0, ...long.slice(start, end))
      layer!.insert(start, end - start)
      start = end
    }
  rows = target
}

function op(name: string, known?: number) {
  const before = rows
  const isColumns = name in orders
  if (isColumns) order = orders[name]
  else if (name === "sort")
    rows = rows.toSorted((a, b) => ((a.id * 37) % n) - ((b.id * 37) % n))
  else
    rows =
      name === "clear" ? allRows : allRows.filter(({ id }) => filters[name](id))
  const start = performance.now()
  if (isPlain) {
    changeTable(before, isColumns)
    return performance.now() - start
  }
  track.style.height = `${rows.length * HEIGHT}px`
  const l = layer!
  const columns = isColumns ? order.map((c) => WIDTHS[c]).join(" ") : undefined
  if (columns && mode !== "edits") l.setColumns(columns)
  if (mode === "small" || mode === "view" || mode === "all") {
    l.reset(rows.length, { rows: mode })
  } else if (mode === "viewkeys" || mode === "allkeys") {
    l.reset(rows.length, {
      rows: mode === "viewkeys" ? "view" : "all",
      keys: [before.map(({ id }) => id), rows.map(({ id }) => id)],
    })
  } else if (mode === "edits") {
    editEach(before, isColumns)
    if (columns) l.setColumns(columns)
  } else if (mode === "select") {
    const held = l.rowOfSelection()
    const range = held === undefined ? undefined : getSelection()!.getRangeAt(0)
    const text = range?.toString() ?? ""
    const id = held === undefined ? undefined : before[held]?.id
    l.reset(rows.length)
    const row = rows.findIndex((row) => row.id === id)
    const cells = row < 0 ? [] : textOf(rows[row])
    const cell = cells.findIndex((cell) => text && cell.includes(text))
    if (cell >= 0) {
      const at = cells[cell].indexOf(text)
      l.select(row, cell, at, at + text.length)
    }
  } else {
    const top = Math.ceil(scroller.scrollTop / HEIGHT)
    l.reset(rows.length)
    if (mode === "caret") {
      l.select(top, 0, 0, 1)
      getSelection()!.collapseToStart()
    } else if (mode === "known") {
      const index = rows.findIndex(({ id }) => id === known)
      const cell = order.indexOf(termColumn)
      const at = textOf(rows[index])[cell].indexOf("marigold")
      l.select(index, cell, at, at + 8)
    }
  }
  for (const el of drawn.values()) el.remove()
  drawn.clear()
  draw()
  return performance.now() - start
}

const nextFrame = () => new Promise((done) => requestAnimationFrame(done))

async function timed(name: string, wait: number) {
  await nextFrame()
  const gaps: number[] = []
  let isRunning = true
  let last = performance.now()
  function tick() {
    const now = performance.now()
    gaps.push(now - last)
    last = now
    if (isRunning) requestAnimationFrame(tick)
  }
  const js = op(name)
  requestAnimationFrame(tick)
  await nextFrame()
  await nextFrame()
  await new Promise((done) => setTimeout(done, wait))
  isRunning = false
  return { js, freeze: Math.max(...gaps) }
}

// Puts a caret at a row, so the next search starts there.
function startAt(index: number) {
  scroller.scrollTop = index * HEIGHT - VIEW / 2
  if (layer) {
    layer.sync()
    layer.select(index, 0, 0, 1)
    getSelection()!.collapseToStart()
  } else
    getSelection()!.collapse(track.children[index].firstChild!.firstChild, 0)
}

function selectWord(index: number) {
  scroller.scrollTop = index * HEIGHT - VIEW / 2
  if (layer) {
    layer.sync()
    layer.select(index, termColumn, 0, 4)
  } else {
    const node = track.children[index].children[termColumn].firstChild!
    getSelection()!.setBaseAndExtent(node, 0, node, 4)
  }
}

function selected() {
  const selection = getSelection()!
  if (!selection.rangeCount) return { text: "" }
  const text = selection.toString()
  if (layer) {
    const row = layer.rowOfSelection()
    return { id: row === undefined ? undefined : rows[row]?.id, text }
  }
  const el = selection.anchorNode?.parentElement?.closest<HTMLElement>("tr")
  return { id: el ? Number(el.dataset.id) : undefined, text }
}

// Compares the layer with the app's rows, then with a rebuilt layer.
function verify() {
  if (!layer) return []
  const wrong: string[] = []
  if (layer.count !== rows.length) wrong.push(`count ${layer.count}`)
  for (let i = 0; i < rows.length; i++)
    if (layer.rows.heldText(i) !== layer.rows.latestText(i))
      wrong.push(`row ${i}: ${JSON.stringify(layer.rows.heldText(i))}`)
  function places() {
    const [a, b] = layer!.rows.inView()
    const out: string[] = []
    for (let i = a; i <= b; i++)
      for (let c = 0; c < order.length; c++) {
        const box = layer!.select(i, c, 0, 1)?.getBoundingClientRect()
        out.push(`${i}:${c} ${box?.x.toFixed(1)},${box?.y.toFixed(1)}`)
      }
    return out
  }
  const kept = places()
  layer.reset()
  const fresh = places()
  kept.forEach((place, k) => {
    if (place !== fresh[k]) wrong.push(`${place} should be ${fresh[k]}`)
  })
  return wrong
}

const api = {
  op,
  timed,
  startAt,
  selectWord,
  selected,
  verify,
  stats: () => layer?.stats(),
  isGrid: () => !!document.querySelector(".fl-grid"),
  scrollTo(id: number) {
    const index = rows.findIndex((row) => row.id === id)
    scroller.scrollTop = index * HEIGHT - VIEW / 2
  },
  isInView(id: number) {
    const el = document.querySelector(`[data-id="${id}"]`)
    const box = el?.getBoundingClientRect()
    return !!box && box.top >= 0 && box.bottom <= VIEW
  },
  /** The index of the k-th row with a match. */
  indexOf: (k: number) =>
    rows.map(({ id }, i) => (hasTerm(id) ? i : -1)).filter((i) => i >= 0)[k],
  ids: () => rows.filter(({ id }) => hasTerm(id)).map(({ id }) => id),
}
declare global {
  interface Window {
    keep: typeof api
  }
}
window.keep = api
document.documentElement.dataset.ready = "1"
