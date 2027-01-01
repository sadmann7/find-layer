import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  Virtualizer,
} from "@tanstack/virtual-core"
import { createTextLayer, type TextLayer } from "../../src/core/text-layer.ts"
import { createTanstackTextLayer } from "../../src/adapters/tanstack-virtual.ts"

const COUNT = 10_000
const STEPS = 40
const query = new URLSearchParams(location.search)
const groupSize = Number(query.get("groupsize")) || undefined
const guess = Number(query.get("guess")) || 40
if (query.has("old")) {
  const { supports } = CSS
  CSS.supports = (...args: [string]) =>
    !args.join().includes("search-text") && supports.apply(CSS, args)
}
const heightOf = (i: number) => 40 + ((i * 7) % 5) * 14

const scroller = document.getElementById("scroller")!
const track = document.getElementById("track")!
const isKnown = query.has("known")
const isIPhone = navigator.userAgent.includes("iPhone")
if (query.has("smooth")) scroller.style.scrollBehavior = "smooth"
const header = query.has("header") ? 300 : 0
track.style.marginTop = `${header}px`
const drawn = new Map<number, HTMLElement>()
let isGliding = false
let isStopped = false
let list: { layer: TextLayer; refresh?(): void; destroy?(): void } | undefined
let other: typeof list

const virtualizer = new Virtualizer<HTMLElement, HTMLElement>({
  count: COUNT,
  getScrollElement: () => scroller,
  estimateSize: isKnown ? heightOf : () => guess,
  overscan: 4,
  scrollMargin: header,
  // Chrome's glide goes on to its own target when the page scrolls meanwhile,
  // and Safari's stops.
  scrollToFn: (...args) => {
    isStopped = true
    if (!isGliding || isIPhone) elementScroll(...args)
  },
  observeElementRect,
  observeElementOffset,
  onChange: draw,
})

function draw() {
  virtualizer._willUpdate()
  track.style.height = `${virtualizer.getTotalSize()}px`
  const items = virtualizer.getVirtualItems()
  const wanted = new Set(items.map(({ index }) => index))
  for (const [index, row] of drawn) {
    if (wanted.has(index)) continue
    row.remove()
    drawn.delete(index)
  }
  for (const { index, start } of items) {
    let row = drawn.get(index)
    if (!row) {
      row = document.createElement("div")
      row.dataset.index = `${index}`
      row.style.cssText = `position:absolute;top:0;left:0;right:0;box-sizing:border-box;border-bottom:1px solid #ccc;height:${heightOf(index)}px`
      drawn.set(index, row)
      track.append(row)
    }
    row.style.transform = `translateY(${start - header}px)`
    virtualizer.measureElement(row)
  }
  list?.refresh?.()
  other?.refresh?.()
}

virtualizer._didMount()
draw()
const shared = {
  container: track,
  groupSize,
  getText: (i: number) => `row ${i} mango${i}`,
}
list = isKnown
  ? {
      layer: createTextLayer({
        ...shared,
        scrollElement: scroller,
        count: COUNT,
        getRowStart: (i) => virtualizer.measurementsCache[i].start - header,
        getRowSize: heightOf,
      }),
    }
  : createTanstackTextLayer(virtualizer, shared)
if (query.has("two")) {
  const container = track.appendChild(document.createElement("div"))
  container.style.cssText = "position:absolute;inset:0 0 auto 50%;height:100%"
  other = createTanstackTextLayer(virtualizer, { ...shared, container })
}

function swap() {
  ;[list, other] = [other, list]
}

function rangeOf(index: number) {
  const word = `mango${index}`
  const walker = document.createTreeWalker(
    list!.layer.element,
    NodeFilter.SHOW_TEXT,
  )
  for (let node; (node = walker.nextNode() as Text | null);) {
    const at = `${node.data}\n`.search(new RegExp(`${word}\\s`))
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + word.length)
    return range
  }
  throw new Error(`No ${word}`)
}

// Instant scrolls send a scrollend each, and a glide sends one when it stops.
addEventListener(
  "scrollend",
  (event) => {
    if (isGliding) event.stopImmediatePropagation()
  },
  true,
)

// Chrome on Android aims at the match once, when it reveals it, and glides there.
async function find(index: number, onStep?: () => boolean) {
  const block = rangeOf(index).startContainer.parentElement!
  for (
    let el: HTMLElement | null = block.closest("[hidden]");
    el;
    el = el.parentElement!.closest("[hidden]")
  ) {
    el.dispatchEvent(new Event("beforematch", { bubbles: true }))
    el.removeAttribute("hidden")
  }
  const view = scroller.getBoundingClientRect()
  const box = rangeOf(index).getBoundingClientRect()
  const from = scroller.scrollTop
  const target = from + (box.top + box.bottom - view.top - view.bottom) / 2
  const end = scroller.scrollHeight - scroller.clientHeight
  const by = Math.max(0, Math.min(end, target)) - from
  isGliding = true
  isStopped = false
  for (let step = 1; step <= STEPS; step++) {
    await new Promise(requestAnimationFrame)
    if (isIPhone && isStopped) break
    if (step === STEPS / 2 && onStep?.() === false) break
    scroller.scrollTo({ top: from + (by * step) / STEPS, behavior: "instant" })
  }
  await new Promise(requestAnimationFrame)
  isGliding = false
  scroller.dispatchEvent(new Event("scrollend"))
  await new Promise((done) => setTimeout(done, 600))
}

function check(index: number) {
  const view = scroller.getBoundingClientRect()
  const box = rangeOf(index).getBoundingClientRect()
  const row = drawn.get(index)?.getBoundingClientRect()
  return {
    isInView: box.top >= view.top && box.bottom <= view.bottom,
    isOnRow: !!row && box.top >= row.top - 1 && box.bottom <= row.bottom + 1,
  }
}

function destroy() {
  list?.destroy?.()
  list = undefined
}

const glide = { find, check, swap, destroy, scroller, virtualizer }

declare global {
  interface Window {
    glide: typeof glide
  }
}
window.glide = glide
