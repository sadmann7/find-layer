import type { TextLayer } from "find-layer"
interface TraceOptions {
  layer: TextLayer
  scroller: HTMLElement
  rowHeight: number
  log: (kind: string, data: object) => void
  selfScroll: boolean
}
export function traceSafari({
  layer,
  scroller,
  rowHeight,
  log,
  selfScroll,
}: TraceOptions) {
  function groupStart(group: HTMLElement) {
    return Math.round(parseFloat(group.style.top) / rowHeight)
  }

  function selection() {
    const sel = getSelection()!
    const node = sel.anchorNode
    if (!node || !layer.element.contains(node))
      return { selection: node ? "outside" : "none" }
    return {
      selection: sel.isCollapsed ? "caret" : "range",
      anchorRow: layer.rowOf(node, sel.anchorOffset),
      anchor: sel.anchorOffset,
      focus: sel.focusOffset,
      sameNode: node === sel.focusNode,
      row: layer.rowOfSelection(),
    }
  }

  function viewport() {
    const top = scroller.scrollTop
    return {
      top,
      first: Math.ceil(top / rowHeight),
      last: Math.floor((top + scroller.clientHeight) / rowHeight) - 1,
    }
  }

  function sample(group?: HTMLElement) {
    const data: ReturnType<typeof selection> &
      ReturnType<typeof viewport> & {
        group?: number
        hidden?: boolean
        target?: boolean
        nodes?: number
        rects?: number[][]
        rect?: number[]
        paintedRow?: number
        clippedRight?: boolean
      } = { ...selection(), ...viewport() }
    if (group) {
      data.group = groupStart(group)
      data.hidden = group.hasAttribute("hidden")
      data.target = group.matches(":target")
      data.nodes = group.childNodes.length
    }
    if (data.selection === "range") {
      const range = getSelection()!.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      const view = scroller.getBoundingClientRect()
      // Safari draws its yellow indicator from the selection's geometry, so
      // every client rect is logged: an extra one points at the layer's DOM.
      data.rects = Array.from(range.getClientRects(), (r) =>
        [r.x - view.x, r.y - view.y, r.width, r.height].map(Math.round),
      )
      data.rect = [rect.x, rect.y, rect.width, rect.height].map(Math.round)
      data.paintedRow = Math.floor(
        (rect.top +
          rect.height / 2 -
          view.top -
          scroller.clientTop +
          data.top) /
          rowHeight,
      )
      data.clippedRight =
        rect.right > view.left + scroller.clientLeft + scroller.clientWidth
    }
    log("frame", data)
  }

  log("trace-start", { selfScroll, ...viewport() })
  // WebKit recomputes its match index only when the selection's bounds are
  // empty at the step, and otherwise adds or subtracts one.
  addEventListener(
    "keydown",
    (e) => {
      if (!(e.metaKey || e.ctrlKey) || !/^[fg]$/i.test(e.key)) return
      const sel = getSelection()!
      const rect = sel.rangeCount
        ? sel.getRangeAt(0).getBoundingClientRect()
        : undefined
      log("shortcut", {
        key: e.key,
        shift: e.shiftKey,
        ...selection(),
        boundsEmpty: !rect || (!rect.width && !rect.height),
      })
    },
    true,
  )
  layer.element.addEventListener(
    "beforematch",
    (e) => {
      const group = e.target
      if (!(group instanceof HTMLElement) || !layer.element.contains(group))
        return
      log("beforematch", {
        group: groupStart(group),
        hidden: group.getAttribute("hidden"),
        target: group.matches(":target"),
        nodes: group.childNodes.length,
        ...selection(),
      })
      requestAnimationFrame(() => {
        sample(group)
        requestAnimationFrame(() => sample(group))
      })
    },
    true,
  )
  document.addEventListener(
    "selectionchange",
    () => {
      log("selectionchange", selection())
      requestAnimationFrame(() => sample())
    },
    true,
  )
  const changes = new MutationObserver((records) => {
    for (const { target, oldValue } of records) {
      if (!(target instanceof HTMLElement)) continue
      log(oldValue === null ? "hidden" : "revealed", {
        group: groupStart(target),
        hidden: target.hasAttribute("hidden"),
        nodes: target.childNodes.length,
      })
    }
  })
  changes.observe(layer.element, {
    subtree: true,
    attributeFilter: ["hidden"],
    attributeOldValue: true,
  })
  const splits = new MutationObserver((records) => {
    const added = new Map<HTMLElement, number>()
    for (const { target, addedNodes } of records) {
      const group =
        target instanceof Element && target.closest<HTMLElement>(".fl-group")
      if (group && !group.classList.contains("fl-ruler"))
        added.set(group, (added.get(group) ?? 0) + addedNodes.length)
    }
    const anchor = getSelection()!.anchorNode
    for (const [group, nodes] of added) {
      log("split", {
        group: groupStart(group),
        added: nodes,
        holdsSelection: !!anchor && group.contains(anchor),
        hidden: group.hasAttribute("hidden"),
      })
    }
  })
  splits.observe(layer.element, { subtree: true, childList: true })
  scroller.addEventListener("scroll", () => log("scroll", viewport()), {
    passive: true,
  })
}
