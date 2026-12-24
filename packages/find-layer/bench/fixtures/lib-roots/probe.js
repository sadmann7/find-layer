// bench/fixtures/probe.ts
function installProbe({
  scroller,
  rowOfStandIn,
  drawnRange,
  foundRow,
  label
}) {
  const log = [];
  const t0 = performance.now();
  const push = (kind, data = {}) => {
    const entry = {
      t: Math.round(performance.now() - t0),
      wall: Date.now(),
      kind,
      ...data
    };
    log.push(entry);
    const el = document.querySelector("#log");
    if (el) {
      el.value += JSON.stringify(entry) + "\n";
      el.scrollTop = el.scrollHeight;
    }
  };
  document.addEventListener(
    "beforematch",
    (event) => {
      const target = event.target;
      push("beforematch", {
        row: rowOfStandIn ? rowOfStandIn(target) : void 0,
        text: (target.textContent || "").slice(0, 60),
        scrollTop: scroller ? Math.round(scroller.scrollTop) : void 0
      });
      requestAnimationFrame(
        () => requestAnimationFrame(
          () => push("after-match", {
            scrollTop: scroller ? Math.round(scroller.scrollTop) : void 0,
            windowY: Math.round(scrollY),
            found: foundRow ? foundRow() : void 0,
            drawn: drawnRange ? drawnRange() : void 0
          })
        )
      );
    },
    true
  );
  let lastSel = "";
  const where = (node) => {
    if (!node) return "none";
    const el = node instanceof Element ? node : node.parentElement;
    if (!el) return "detached";
    if (!el.isConnected) return "detached";
    const hidden = el.closest("[hidden]");
    if (hidden) return "hidden:" + (hidden.getAttribute("hidden") || "plain");
    const row = el.closest("[data-row]");
    if (row) return "row:" + row.dataset.row;
    return "page:" + el.tagName.toLowerCase();
  };
  const selectionInfo = () => {
    const s = getSelection();
    if (!s || !s.rangeCount) return "none";
    return `${s.isCollapsed ? "caret" : "range"} in ${where(s.anchorNode)} "${s.toString().slice(0, 30)}"`;
  };
  document.addEventListener("selectionchange", () => {
    const now = selectionInfo();
    if (now !== lastSel) {
      lastSel = now;
      push("selection", { sel: now });
    }
  });
  if (scroller) {
    let pending = false;
    scroller.addEventListener(
      "scroll",
      () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          push("scroll", { scrollTop: Math.round(scroller.scrollTop) });
        });
      },
      { passive: true }
    );
  }
  addEventListener("focus", () => push("window-focus"));
  addEventListener("blur", () => push("window-blur"));
  addEventListener(
    "keydown",
    (e) => {
      if (e.metaKey || e.ctrlKey)
        push("keydown", { key: e.key, ctrl: e.ctrlKey, meta: e.metaKey });
    },
    true
  );
  const longTasks = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        longTasks.push({
          start: Math.round(e.startTime),
          ms: Math.round(e.duration),
          wall: Math.round(performance.timeOrigin + e.startTime)
        });
    }).observe({ type: "longtask", buffered: true });
  } catch {
  }
  const frames = [];
  let last = performance.now();
  const tick = (now) => {
    frames.push(now - last);
    last = now;
    if (frames.length > 600) frames.shift();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  async function scrollTest(ms = 2e3, step = 80) {
    const out = [];
    const start = performance.now();
    let prev = start;
    await new Promise((resolve) => {
      const go = (now) => {
        out.push(now - prev);
        prev = now;
        scroller.scrollTop += step;
        if (now - start < ms) requestAnimationFrame(go);
        else resolve();
      };
      requestAnimationFrame(go);
    });
    out.shift();
    const s = [...out].sort((a, b) => a - b);
    return {
      frames: out.length,
      median: s[s.length >> 1],
      p95: s[Math.floor(s.length * 0.95)],
      max: s[s.length - 1]
    };
  }
  const probe = {
    label,
    log,
    push,
    selection: selectionInfo,
    state: () => ({
      scrollTop: scroller ? Math.round(scroller.scrollTop) : void 0,
      found: foundRow ? foundRow() : void 0,
      drawn: drawnRange ? drawnRange() : void 0,
      selection: selectionInfo(),
      nodes: document.getElementsByTagName("*").length
    }),
    scrollTest,
    longTasks,
    clear: () => log.length = 0
  };
  window.__probe = probe;
  return probe;
}
function inView(scroller, el) {
  if (!el) return false;
  const a = scroller.getBoundingClientRect();
  const b = el.getBoundingClientRect();
  return b.top >= a.top - 1 && b.bottom <= a.bottom + 1 && b.height > 0;
}
export {
  inView,
  installProbe
};
