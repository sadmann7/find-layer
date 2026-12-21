// One list per pattern the docs recommend, with and without the layer:
// ?pattern=grid|list|chat &layer=0|1 &live=1 for a status beside a chat.
import { createTextLayer } from "../../site/lib/find-layer.js"
import { wrapText } from "../../site/lib/find-layer-wrap.js"

const params = new URLSearchParams(location.search)
const pattern = params.get("pattern") ?? "grid"
const hasLayer = params.get("layer") !== "0"
const overscan = Number(params.get("overscan") ?? 2)
const isChat = pattern === "chat"
const isLabeled = params.get("label") === "1"
const size = isChat ? 60 : 20
const word = "mangotrio"
const target = 1500

let count = 2000
const texts = new Map()
const cells = (i) => [
  `ID-${i}`,
  `Customer ${i}`,
  i === target || (params.has("many") && i % 500 === 0) ? word : `note ${i}`,
]
const bodyOf = (i) =>
  texts.get(i) ?? (i === target ? `Message ${word}` : `Message ${i}`)
const lineOf = (i) => (i === target ? `Name ${word}` : `Name ${i}`)

const scroller = document.getElementById("scroller")
const track = document.getElementById("track")
const drawn = new Map()

scroller.tabIndex = 0
scroller.setAttribute(
  "aria-label",
  { grid: "Orders", list: "Names", chat: "Chat" }[pattern],
)
scroller.setAttribute(
  "role",
  { grid: "grid", list: "list", chat: params.get("role") ?? "feed" }[pattern],
)
if (pattern === "grid") {
  scroller.setAttribute("aria-rowcount", String(count))
  scroller.setAttribute("aria-colcount", "3")
}

function element(tag, attributes, text = "") {
  const el = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value)
  el.textContent = text
  return el
}

function makeRow(i) {
  if (pattern === "grid") {
    const row = element("div", {
      class: "row",
      role: "row",
      "aria-rowindex": i + 1,
      "aria-label": `Order ${i + 1}`,
    })
    cells(i).forEach((text, c) => {
      const cell = element("div", { role: "gridcell", "aria-colindex": c + 1 })
      if (params.get("variant") === "img") {
        cell.append(element("span", { role: "img", "aria-label": text }))
      } else if (hasLayer) cell.setAttribute("aria-label", text)
      else cell.textContent = text
      row.append(cell)
    })
    return row
  }
  if (pattern === "list") {
    const row = element("div", {
      class: "row",
      role: "listitem",
      "aria-posinset": i + 1,
      "aria-setsize": count,
    })
    if (!hasLayer) row.textContent = lineOf(i)
    else if (isLabeled) row.setAttribute("aria-label", lineOf(i))
    if (params.has("button") && i === 3) {
      const button = element("button", { type: "button" }, "Edit")
      button.style.cssText = "position:absolute;left:250px;top:0"
      row.append(button)
    }
    return row
  }
  const row = element("article", {
    class: "row",
    "aria-labelledby": `author-${i}`,
    "aria-posinset": i + 1,
    "aria-setsize": count,
  })
  row.append(element("h3", { id: `author-${i}` }, i % 2 ? "Sam" : "You"))
  if (hasLayer) row.append(element("div", { "aria-owns": `text-${i}` }))
  row.append(
    element("p", { class: hasLayer ? "body is-hidden" : "body" }, bodyOf(i)),
    element("button", { type: "button" }, "Copy"),
  )
  return row
}

function render() {
  track.style.height = `${count * size}px`
  const from = Math.max(0, Math.floor(scroller.scrollTop / size) - overscan)
  const to = Math.min(
    count - 1,
    Math.floor((scroller.scrollTop + scroller.clientHeight - 1) / size) +
      overscan,
  )
  for (const [i, row] of drawn)
    if (i < from || i > to) {
      row.remove()
      drawn.delete(i)
    }
  let next = track.querySelector(".fl-layer")
  for (let i = to; i >= from; i--) {
    let row = drawn.get(i)
    if (!row) {
      row = makeRow(i)
      row.style.top = `${i * size}px`
      row.style.height = `${size}px`
      track.insertBefore(row, next)
      drawn.set(i, row)
    }
    next = row
  }
}

document.body.classList.add(params.get("variant") || "base")
document.body.classList.toggle("is-labeled", isLabeled)
render()
scroller.addEventListener("scroll", render)

const layer = hasLayer
  ? createTextLayer({
      container: track,
      scrollElement: scroller,
      count,
      rowHeight: size,
      ...(pattern === "grid" && {
        getText: cells,
        columns: [0, 120, 360],
        ariaHidden: params.get("ariahidden") !== "0",
      }),
      ...(pattern === "list" && {
        getText: lineOf,
        ariaHidden: isLabeled,
      }),
      ...(isChat && {
        wrap: wrapText,
        getText: bodyOf,
        getRowClass: () => "body",
        getRowId: (i) => `text-${i}`,
        ...(params.has("match") && { overscan }),
      }),
    })
  : undefined

let status
if (params.get("live") === "1") {
  status = element("div", { role: "status" })
  document.body.append(status)
}

window.check = {
  layer,
  scroller,
  render,
  target,
  word,
  /** Adds a reply and grows it word by word, then reports it in the status. */
  async stream(words, every = 100) {
    const i = count++
    texts.set(i, "")
    layer?.insert(i, 1)
    render()
    scroller.scrollTop = scroller.scrollHeight
    render()
    for (let k = 1; k <= words.length; k++) {
      await new Promise((done) => setTimeout(done, every))
      texts.set(i, words.slice(0, k).join(" "))
      const own = drawn.get(i)?.querySelector("p")
      if (own?.firstChild) own.firstChild.data = bodyOf(i)
      else if (own) own.textContent = bodyOf(i)
      layer?.update(i)
    }
    if (status) status.textContent = "Reply finished"
  },
}
document.documentElement.dataset.ready = "1"
