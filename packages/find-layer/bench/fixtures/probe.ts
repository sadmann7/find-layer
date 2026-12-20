// Instrumentation shared by the prototypes. Records what native find does to
// the page, so a harness (or a person) can read it back: beforematch targets,
// selection, scroll, and which rows are drawn. Nothing here changes behavior.

interface ProbeOptions {
  scroller: HTMLElement
  rowOfStandIn?: (element: Element) => number | undefined
  drawnRange: () => string | number[]
  foundRow: () => number | undefined
  label: string
}
interface ProbeEvent {
  row?: number
  t: number
  wall: number
  kind: string
}
declare global {
  interface Window {
    __probe: ReturnType<typeof installProbe>
    __page: {
      timings: Record<string, number>
      layer?: import("find-layer").TextLayer
      rows?: ReturnType<typeof import("./data.ts").makeRows>
      resizeTrack?: () => void
      rowEl?: (i: number) => HTMLElement | undefined
    }
  }
}

export function installProbe({
  scroller,
  rowOfStandIn,
  drawnRange,
  foundRow,
  label,
}: ProbeOptions) {
  const log: ProbeEvent[] = []
  const t0 = performance.now()
  const push = (kind: string, data = {}) => {
    const entry = {
      t: Math.round(performance.now() - t0),
      wall: Date.now(),
      kind,
      ...data,
    }
    log.push(entry)
    const el = document.querySelector<HTMLTextAreaElement>("#log")
    if (el) {
      el.value += JSON.stringify(entry) + "\n"
      el.scrollTop = el.scrollHeight
    }
  }

  document.addEventListener(
    "beforematch",
    (event) => {
      const target = event.target as Element
      push("beforematch", {
        row: rowOfStandIn ? rowOfStandIn(target) : undefined,
        text: (target.textContent || "").slice(0, 60),
        scrollTop: scroller ? Math.round(scroller.scrollTop) : undefined,
      })
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          push("after-match", {
            scrollTop: scroller ? Math.round(scroller.scrollTop) : undefined,
            windowY: Math.round(scrollY),
            found: foundRow ? foundRow() : undefined,
            drawn: drawnRange ? drawnRange() : undefined,
          }),
        ),
      )
    },
    true,
  )

  let lastSel = ""
  const where = (node: Node | null) => {
    if (!node) return "none"
    const el = node instanceof Element ? node : node.parentElement
    if (!el) return "detached"
    if (!el.isConnected) return "detached"
    const hidden = el.closest("[hidden]")
    if (hidden) return "hidden:" + (hidden.getAttribute("hidden") || "plain")
    const row = el.closest<HTMLElement>("[data-row]")
    if (row) return "row:" + row.dataset.row
    return "page:" + el.tagName.toLowerCase()
  }
  const selectionInfo = () => {
    const s = getSelection()!
    if (!s || !s.rangeCount) return "none"
    return `${s.isCollapsed ? "caret" : "range"} in ${where(s.anchorNode)} "${s.toString().slice(0, 30)}"`
  }
  document.addEventListener("selectionchange", () => {
    const now = selectionInfo()
    if (now !== lastSel) {
      lastSel = now
      push("selection", { sel: now })
    }
  })
  if (scroller) {
    let pending = false
    scroller.addEventListener(
      "scroll",
      () => {
        if (pending) return
        pending = true
        requestAnimationFrame(() => {
          pending = false
          push("scroll", { scrollTop: Math.round(scroller.scrollTop) })
        })
      },
      { passive: true },
    )
  }
  addEventListener("focus", () => push("window-focus"))
  addEventListener("blur", () => push("window-blur"))
  addEventListener(
    "keydown",
    (e) => {
      if (e.metaKey || e.ctrlKey)
        push("keydown", { key: e.key, ctrl: e.ctrlKey, meta: e.metaKey })
    },
    true,
  )

  // Long main-thread tasks (over 50 ms), which include the browser's own find
  // work: counting matches and laying out what it reveals.
  const longTasks: { start: number; ms: number; wall: number }[] = []
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        longTasks.push({
          start: Math.round(e.startTime),
          ms: Math.round(e.duration),
          wall: Math.round(performance.timeOrigin + e.startTime),
        })
    }).observe({ type: "longtask", buffered: true })
  } catch {}

  const frames: number[] = []
  let last = performance.now()
  const tick = (now: number) => {
    frames.push(now - last)
    last = now
    if (frames.length > 600) frames.shift()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)

  async function scrollTest(ms = 2000, step = 80) {
    const out: number[] = []
    const start = performance.now()
    let prev = start
    await new Promise<void>((resolve) => {
      const go = (now: number) => {
        out.push(now - prev)
        prev = now
        scroller.scrollTop += step
        if (now - start < ms) requestAnimationFrame(go)
        else resolve()
      }
      requestAnimationFrame(go)
    })
    out.shift()
    const s = [...out].sort((a, b) => a - b)
    return {
      frames: out.length,
      median: s[s.length >> 1],
      p95: s[Math.floor(s.length * 0.95)],
      max: s[s.length - 1],
    }
  }

  const probe = {
    label,
    log,
    push,
    selection: selectionInfo,
    state: () => ({
      scrollTop: scroller ? Math.round(scroller.scrollTop) : undefined,
      found: foundRow ? foundRow() : undefined,
      drawn: drawnRange ? drawnRange() : undefined,
      selection: selectionInfo(),
      nodes: document.getElementsByTagName("*").length,
    }),
    scrollTest,
    longTasks,
    clear: () => (log.length = 0),
  }
  window.__probe = probe
  return probe
}

// Whether a row's box is fully inside the scroller's visible box.
export function inView(scroller: HTMLElement, el: Element | null) {
  if (!el) return false
  const a = scroller.getBoundingClientRect()
  const b = el.getBoundingClientRect()
  return b.top >= a.top - 1 && b.bottom <= a.bottom + 1 && b.height > 0
}
