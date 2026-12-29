import type { LayerRows, TextLayerOptions } from "./text-layer"
import { allowsSelection, INTERACTIVE } from "./user-select"

declare const process: { env: { NODE_ENV?: string } }

const SETTLE_MS = 500

const strip = (text: string) => text.replace(/\s+/g, "")

const quote = (text: string) =>
  JSON.stringify(text.length > 60 ? text.slice(0, 60) + "…" : text)

function warnRowSize({ getRowSize, getRowStart }: TextLayerOptions) {
  if (getRowSize && !getRowStart)
    console.warn(
      "find-layer: getRowSize needs getRowStart too. Without it, every row starts at a multiple of rowHeight.",
    )
}

function watchLayer(
  layer: HTMLElement,
  options: TextLayerOptions,
  rows: LayerRows,
) {
  const { container, scrollElement, selectable, visibleText, wrap } = options
  const doc = layer.ownerDocument
  const isPage =
    scrollElement === doc.defaultView || scrollElement === doc.scrollingElement
  const root = isPage ? container : (scrollElement as HTMLElement)
  let hasCheckedHidden = false
  let hasWarnedStale = false
  let hasWarnedTwice = !!visibleText
  let timer: ReturnType<typeof setTimeout> | undefined
  let frame = 0

  function checkOnceStill() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    // Background tabs run timers but no frames, so bindings can't update the layer.
    timer = setTimeout(() => {
      frame = requestAnimationFrame(() => {
        checkHidden()
        try {
          check()
        } catch {
          // getText can throw while the app has fewer rows than its virtualizer's count.
        }
      })
    }, SETTLE_MS)
  }

  function checkHidden() {
    const hidden = layer.querySelector("[hidden=until-found]")
    if (!hidden || hasCheckedHidden) return
    hasCheckedHidden = true
    if (getComputedStyle(hidden).display === "none")
      console.warn(
        'find-layer: a style gives hidden rows display: none, so Find can only reach the rows in view. Leave them out of it with [hidden]:not([hidden="until-found"]).',
      )
  }

  function check() {
    const [first, last] = rows.inView()
    const inView = Array.from({ length: last - first + 1 }, (_, k) => first + k)
    const stale = inView.find((i) => rows.heldText(i) !== rows.latestText(i))
    if (stale !== undefined) {
      if (hasWarnedStale) return
      hasWarnedStale = true
      console.warn(
        `find-layer: Find searches old text. Row ${stale} is ${quote(rows.heldText(stale))} in the text layer, but getText returns ${quote(rows.latestText(stale))}. After your rows change, call layer.update(${stale}) for an edit, layer.insert or layer.remove for rows that came or went, or layer.reset() for a sort or filter.`,
      )
      return
    }
    if (!hasWarnedTwice) checkTwice(inView)
  }

  function checkTwice(inView: number[]) {
    const wrapped = layer.querySelectorAll<HTMLElement>(
      ":scope > :not([hidden]) > .fl-row:not([hidden])",
    )
    const cells = wrapped.length
      ? Array.from(wrapped, (row) => [row.textContent])
      : inView.map((i) => rows.heldText(i).split("\t"))
    const uses = new Map<string, number>()
    for (const text of cells.flatMap((row) => Array.from(new Set(row))))
      uses.set(text, (uses.get(text) ?? 0) + 1)
    const uniqueWords = cells
      .map((row) =>
        row.filter((text) => /\p{L}/u.test(text) && uses.get(text) === 1),
      )
      .filter((row) => row.length)
    const drawn = textsDrawnByApp()
    const twice = uniqueWords.flatMap(
      (row) => row.find((text) => drawn.has(strip(text))) ?? [],
    )
    if (twice.length < 3 || twice.length * 2 < uniqueWords.length) return
    hasWarnedTwice = true
    console.warn(
      `find-layer: Find counts visible text twice. Both your row and the text layer draw ${quote(twice[0])}. Hide your copy with visibility: hidden, or keep it and pass visibleText: appText() from "find-layer/app-text".`,
    )
  }

  function textsDrawnByApp() {
    const texts = new Map<Element, string>()
    const range = doc.createRange()
    const walker = doc.createTreeWalker(root, 5, (node) =>
      (node as Element).matches?.(".fl-layer") ? 2 : 1,
    )
    while (walker.nextNode()) {
      const node = walker.currentNode
      const parent = node.parentElement
      if (node.nodeType !== 3 || !parent) continue
      range.selectNodeContents(node)
      if (
        !range.getClientRects().length ||
        getComputedStyle(parent).visibility !== "visible"
      )
        continue
      let el: Element | null = parent
      while (el && el !== root) {
        texts.set(el, (texts.get(el) ?? "") + strip((node as Text).data))
        el = el.parentElement
      }
    }
    return new Set(texts.values())
  }

  const observer = new MutationObserver(checkOnceStill)
  observer.observe(root, {
    childList: true,
    characterData: true,
    subtree: true,
  })
  doc.addEventListener("scroll", checkOnceStill, true)
  warnRowSize(options)
  checkOnceStill()
  const stopWarning =
    wrap || visibleText || selectable !== undefined
      ? undefined
      : warnOnDrag(container)
  return () => {
    stopWarning?.()
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    observer.disconnect()
    doc.removeEventListener("scroll", checkOnceStill, true)
  }
}

let hasWarnedDrag = false

function warnOnDrag(container: HTMLElement) {
  const doc = container.ownerDocument
  let start: MouseEvent | undefined
  const onMouseDown = (event: MouseEvent) => {
    const isText = !(event.target as Element).closest(INTERACTIVE)
    start = isText && !event.button ? event : undefined
  }
  const onMouseUp = ({ clientX, clientY }: MouseEvent) => {
    if (hasWarnedDrag || !start || start.defaultPrevented) return
    if (Math.hypot(clientX - start.clientX, clientY - start.clientY) < 20)
      return
    if (String(doc.getSelection()).trim() || !allowsSelection(container)) return
    hasWarnedDrag = true
    console.warn(
      "find-layer: a drag over this list selected no text. Pass `selectable: mouseSelection` from find-layer/mouse-selection so people can select and copy it, or `selectable: false` to hide this warning.",
    )
  }
  container.addEventListener("mousedown", onMouseDown)
  container.addEventListener("mouseup", onMouseUp)
  return () => {
    container.removeEventListener("mousedown", onMouseDown)
    container.removeEventListener("mouseup", onMouseUp)
  }
}

export let watchInDev: typeof watchLayer | undefined
try {
  if (process.env.NODE_ENV !== "production") watchInDev = watchLayer
} catch {
  // Bundlers replace the expression. Without one, process doesn't exist.
}
