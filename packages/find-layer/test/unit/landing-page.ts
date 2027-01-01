// A list that draws its rows a moment after a scroll, measures them then, and
// never corrects the scroll.
import { createTextLayer } from "../../src/core/text-layer.ts"

const COUNT = 2000
const GUESS = 28
const query = new URLSearchParams(location.search)
const height = Number(query.get("height"))
const isPage = query.has("page")
const scroller = document.getElementById("scroller")!
const list = document.getElementById("list")!
if (!isPage) scroller.style.cssText = "height:400px;overflow:auto"

const sizes = Array.from({ length: COUNT }, () => GUESS)
const startOf = (i: number) =>
  sizes.slice(0, i).reduce((sum, size) => sum + size, 0)
const pane = isPage ? document.scrollingElement! : scroller

const layer = createTextLayer({
  container: list,
  scrollElement: isPage ? window : scroller,
  count: COUNT,
  getText: (i) => `row ${i} mango${i}`,
  getRowStart: startOf,
  getRowSize: (i) => sizes[i],
})

const frames = async (count: number) => {
  while (count--) await new Promise(requestAnimationFrame)
}

function measureAround(row: number) {
  sizes.fill(height, Math.max(0, row - 100), row + 100)
  layer.measure()
}

/** Reveals a row the way the browser's Find does. */
async function find(row: number, isKnown: boolean, onLand?: () => void) {
  const word = `mango${row}`
  // Firefox's blocks sit in shadow roots.
  const block = [layer.element, ...layer.element.children]
    .flatMap((el) => [...(el.shadowRoot ?? el).querySelectorAll(".fl-group")])
    .find((el) => el.textContent.includes(word)) as HTMLElement
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let text = walker.nextNode() as Text
  while (!text.data.includes(word)) text = walker.nextNode() as Text
  const at = text.data.indexOf(word)
  if (isKnown) getSelection()!.setBaseAndExtent(text, at, text, at + 5)
  block.dispatchEvent(new Event("beforematch", { bubbles: true }))
  block.removeAttribute("hidden")
  pane.scrollTop = startOf(row) + GUESS / 2 - pane.clientHeight / 2
  onLand?.()
  await frames(3)
}

function isInView(row: number) {
  const top = startOf(row) - pane.scrollTop
  return top >= 0 && top + sizes[row] <= pane.clientHeight
}

window.landing = { find, frames, isInView, layer, measureAround, pane }

declare global {
  interface Window {
    landing: {
      find: typeof find
      frames: typeof frames
      isInView: typeof isInView
      layer: typeof layer
      measureAround: typeof measureAround
      pane: Element
    }
  }
}
