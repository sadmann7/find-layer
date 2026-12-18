// Bundled from https://github.com/vercel-labs/ui (Apache-2.0, see LICENSE in this folder) as a baseline for the benchmarks.
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// vercel-labs/ui/packages/core/src/foundation/motion/panel.ts
function supportsHiddenUntilFound() {
  return typeof document !== "undefined" && "onbeforematch" in document.body;
}
var init_panel = __esm({
  "vercel-labs/ui/packages/core/src/foundation/motion/panel.ts"() {
    "use strict";
  }
});

// vercel-labs/ui/packages/core/src/foundation/lists/findable-rows.ts
var findable_rows_exports = {};
__export(findable_rows_exports, {
  attachFindable: () => attachFindable
});
function attachFindable(host, parent) {
  if (!supportsHiddenUntilFound()) {
    return void 0;
  }
  const doc = parent.ownerDocument;
  const group = () => {
    const el = doc.createElement("div");
    el.setAttribute("hidden", "until-found");
    return el;
  };
  const layer = () => {
    const el = doc.createElement("div");
    el.setAttribute(findableLayer, "");
    Object.assign(el.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: "0",
      height: "0"
    });
    el.addEventListener("beforematch", onMatch);
    return el;
  };
  const layers = {
    before: layer(),
    after: layer(),
    beforeEdge: group(),
    afterEdge: group()
  };
  let owners = /* @__PURE__ */ new WeakMap();
  let standIns = [];
  let homes = [];
  let texts = [];
  let spaces = [];
  let split;
  const touched = /* @__PURE__ */ new Set();
  let kept = /* @__PURE__ */ new Set();
  let parked = -1;
  let holding = false;
  let matching = -1;
  const groupOf = (index) => Math.floor(index / standInGroup);
  function onMatch(event) {
    const index = owners.get(event.target);
    if (index !== void 0) {
      matched(index);
    }
  }
  function fill(el, index, pieces) {
    const nodes = pieces.map((piece) => doc.createTextNode(piece));
    const between2 = nodes.slice(1).map(() => doc.createTextNode(" "));
    el.replaceChildren();
    nodes.forEach(
      (node, part) => el.append(node, ...between2[part] ? [between2[part]] : [])
    );
    texts[index] = nodes;
    spaces[index] = between2;
  }
  function build() {
    const count = host.count();
    releaseParked();
    owners = /* @__PURE__ */ new WeakMap();
    standIns = [];
    homes = [];
    texts = [];
    spaces = [];
    split = void 0;
    for (let start = 0; start < count; start += standInGroup) {
      homes.push(group());
      for (let index = start; index < Math.min(count, start + standInGroup); index++) {
        const el = doc.createElement("div");
        el.setAttribute("hidden", "until-found");
        fill(el, index, host.pieces(index));
        owners.set(el, index);
        standIns.push(el);
      }
    }
    layers.before.replaceChildren(layers.beforeEdge);
    layers.after.replaceChildren(layers.afterEdge);
    for (const index of host.slots.keys()) {
      adopt(index);
    }
    sync();
  }
  function adopt(index) {
    const own = host.slots.get(index);
    if (!own || index >= standIns.length || index === matching) {
      return;
    }
    own.forEach((slot, part) => {
      const node = texts[index]?.[part];
      if (slot && node && node.parentNode !== slot.el) {
        slot.el.replaceChildren(node);
      }
    });
  }
  function restore(index, part) {
    const node = texts[index]?.[part];
    const standIn = standIns[index];
    if (!node || !standIn) {
      return;
    }
    const space = spaces[index]?.[part];
    if (space) {
      standIn.insertBefore(node, space);
    } else {
      standIn.append(node);
    }
  }
  function sync() {
    if (holding) {
      return;
    }
    if (standIns.length !== host.count()) {
      return build();
    }
    const [from, to] = host.range();
    const lo = from < 0 ? homes.length : groupOf(from);
    const hi = from < 0 ? homes.length - 1 : groupOf(to);
    const items = host.items();
    if (split && split.lo === lo && split.hi === hi && split.from >= 0 && from >= 0 && from <= split.to && to >= split.from) {
      shiftEdges(from, to);
    } else {
      regroup(from, to, lo, hi);
    }
    const next = new Set(
      items.map((item) => item.index).filter((index) => index < from || index > to)
    );
    for (const index of kept) {
      if (!next.has(index)) {
        standIns[index]?.setAttribute("hidden", "until-found");
      }
    }
    for (const index of next) {
      if (index !== parked) {
        standIns[index]?.setAttribute("hidden", "");
      }
    }
    kept = next;
    split = { lo, hi, from, to };
    if (parked !== -1 && !items.some((item) => item.index === parked)) {
      releaseParked();
    }
  }
  const between = (start, end) => {
    const list = [];
    for (let index = start; index < end; index++) {
      if (index !== parked && standIns[index]) {
        list.push(standIns[index]);
      }
    }
    return list;
  };
  function shiftEdges(from, to) {
    const old = split;
    if (from > old.from) {
      layers.beforeEdge.append(...between(old.from, from));
    } else {
      for (const el of between(from, old.from)) {
        el.remove();
      }
    }
    if (to < old.to) {
      layers.afterEdge.prepend(...between(to + 1, old.to + 1));
    } else {
      for (const el of between(old.to + 1, to + 1)) {
        el.remove();
      }
    }
  }
  function regroup(from, to, lo, hi) {
    const { beforeEdge, afterEdge } = layers;
    const first = split ? Math.min(split.lo, lo) : 0;
    const last = split ? Math.max(split.hi, hi) : homes.length - 1;
    const rebuild = new Set(touched);
    touched.clear();
    for (let at = first; at <= last; at++) {
      rebuild.add(at);
    }
    for (const at of rebuild) {
      const home = homes[at];
      if (!home) {
        continue;
      }
      home.replaceChildren(
        ...between(at * standInGroup, (at + 1) * standInGroup)
      );
      home.setAttribute("hidden", "until-found");
    }
    for (let at = first; at <= last; at++) {
      homes[at]?.remove();
    }
    beforeEdge.before(...homes.slice(first, Math.min(lo, last + 1)));
    afterEdge.after(...homes.slice(Math.max(hi + 1, first), last + 1));
    beforeEdge.replaceChildren(
      ...from < 0 ? [] : between(lo * standInGroup, from)
    );
    afterEdge.replaceChildren(
      ...from < 0 ? [] : between(to + 1, Math.min(standIns.length, (hi + 1) * standInGroup))
    );
    beforeEdge.setAttribute("hidden", "until-found");
    afterEdge.setAttribute("hidden", "until-found");
  }
  function placeBack(index) {
    const el = standIns[index];
    if (!el) {
      return;
    }
    const at = groupOf(index);
    const old = split;
    if (!old) {
      el.remove();
      touched.add(at);
      return;
    }
    const into = at < old.lo || at > old.hi ? homes[at] : index < old.from ? layers.beforeEdge : index > old.to ? layers.afterEdge : void 0;
    if (!into) {
      return void el.remove();
    }
    let next;
    for (let after = index + 1; after < standIns.length && groupOf(after) <= at + 1; after++) {
      if (standIns[after].parentElement === into) {
        next = standIns[after];
        break;
      }
    }
    into.insertBefore(el, next ?? null);
  }
  function releaseParked() {
    if (parked === -1) {
      return;
    }
    const index = parked;
    const el = standIns[index];
    parked = -1;
    if (!el) {
      return;
    }
    el.removeAttribute("style");
    el.setAttribute("hidden", "until-found");
    placeBack(index);
  }
  function matched(index) {
    const el = standIns[index];
    const scroller = host.scroller();
    if (!scroller || !el) {
      return;
    }
    if (parked !== -1 && parked !== index) {
      releaseParked();
    }
    holding = true;
    matching = index;
    host.reveal(index);
    const box = scroller.getBoundingClientRect();
    const origin = (el.closest(`[${findableLayer}]`) ?? layers.after).getBoundingClientRect();
    const { start, size } = host.place(index);
    const horizontal = host.horizontal();
    Object.assign(el.style, {
      position: "absolute",
      left: `${box.left + scroller.clientLeft - origin.left + (horizontal ? start : 0)}px`,
      top: `${box.top + scroller.clientTop - origin.top + (horizontal ? 0 : start)}px`,
      width: `${horizontal ? size : scroller.clientWidth}px`,
      height: `${horizontal ? scroller.clientHeight : size}px`,
      overflow: "hidden",
      opacity: "0",
      pointerEvents: "none"
    });
    parked = index;
    const settle = () => {
      holding = false;
      matching = -1;
      const target = host.elements.get(index) ?? host.slots.get(index)?.find(Boolean)?.el;
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (host.slots.get(index)?.some(Boolean)) {
        adopt(index);
        if (parked === index) {
          releaseParked();
        }
        return sync();
      }
      const row = host.elements.get(index);
      if (parked === index && row) {
        Object.assign(el.style, {
          left: "0",
          top: "0",
          width: "100%",
          height: "100%"
        });
        row.append(el);
      }
      sync();
    };
    if (typeof requestAnimationFrame === "undefined") {
      settle();
    } else {
      requestAnimationFrame(settle);
    }
  }
  function refresh() {
    if (standIns.length !== host.count()) {
      return build();
    }
    for (let index = 0; index < standIns.length; index++) {
      const pieces = host.pieces(index);
      const nodes = texts[index];
      if (pieces.length !== nodes.length) {
        for (const node of nodes) {
          node.remove();
        }
        fill(standIns[index], index, pieces);
        adopt(index);
        continue;
      }
      for (let part = 0; part < pieces.length; part++) {
        if (nodes[part].data !== pieces[part]) {
          nodes[part].data = pieces[part];
        }
      }
    }
  }
  parent.prepend(layers.before);
  parent.append(layers.after);
  build();
  return {
    sync,
    refresh,
    adopt,
    // Also when another row's text pushed it out of `el`.
    restore(index, part, el) {
      const node = texts[index]?.[part];
      if (node && (node.parentNode === el || !node.parentNode)) {
        restore(index, part);
      }
    },
    matching: () => matching,
    release: releaseParked,
    detach() {
      layers.before.remove();
      layers.after.remove();
      releaseParked();
    }
  };
}
var standInGroup, findableLayer;
var init_findable_rows = __esm({
  "vercel-labs/ui/packages/core/src/foundation/lists/findable-rows.ts"() {
    "use strict";
    init_panel();
    standInGroup = 100;
    findableLayer = "data-findable-layer";
  }
});

// vercel-labs/ui/packages/core/src/foundation/lists/virtualizer.ts
var loading;
var load = () => loading ??= Promise.resolve().then(() => (init_findable_rows(), findable_rows_exports));
var aimEnds = ["pointerdown", "keydown", "wheel", "scrollend"];
function createVirtualizer(options) {
  const keyOf = (index) => options.key?.(index) ?? String(index);
  const sizes = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  let scroller;
  let offset = 0;
  let viewport = 0;
  let starts = [];
  let dirty = true;
  let snapshot = [];
  let total = 0;
  let endedAt = -1;
  const measured = /* @__PURE__ */ new Map();
  let resizes;
  const resized = /* @__PURE__ */ new Set();
  let resizeFrame = 0;
  const elements = /* @__PURE__ */ new Map();
  const slots = /* @__PURE__ */ new Map();
  let tokens = 0;
  let foundIndex = -1;
  let find;
  let windowFrom = -1;
  let windowTo = -1;
  let scrolled = false;
  let landed = false;
  let aimed;
  const margin = () => options.scrollMargin ?? 0;
  const sizeOf = (index) => sizes.get(keyOf(index)) ?? options.estimate(index);
  function layout() {
    if (!dirty && starts.length === options.count()) {
      return;
    }
    dirty = false;
    const count = options.count();
    starts = new Array(count);
    let at = 0;
    for (let i = 0; i < count; i++) {
      starts[i] = at;
      at += sizeOf(i);
    }
    total = at;
  }
  function rowAt(at) {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = low + high >> 1;
      if (starts[middle] + sizeOf(middle) <= at) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return Math.max(0, low);
  }
  function compute() {
    layout();
    const count = starts.length;
    const overscan = options.overscan ?? 4;
    const indexes = /* @__PURE__ */ new Set();
    if (count) {
      const from = rowAt(Math.max(0, offset - margin()));
      let to = from;
      const end = offset - margin() + viewport;
      while (to < count - 1 && starts[to] + sizeOf(to) < end) {
        to++;
      }
      if (scrolled && aimed !== void 0) {
        landed = false;
        if (Math.abs(offset - aimed) < 1) {
          aimed = void 0;
        }
      } else if (scrolled) {
        landed = true;
        for (let i = from; i <= to && landed; i++) {
          landed = !sizes.has(keyOf(i));
        }
      }
      windowFrom = Math.max(0, from - overscan);
      windowTo = Math.min(count - 1, to + overscan);
      for (let i = windowFrom; i <= windowTo; i++) {
        indexes.add(i);
      }
      scrolled = false;
      for (const index of options.keep?.() ?? []) {
        if (index >= 0 && index < count) {
          indexes.add(index);
        }
      }
      if (options.onEnd && to >= count - 1 - (options.endThreshold ?? 10) && endedAt !== count) {
        endedAt = count;
        queueMicrotask(() => options.onEnd?.());
      }
    }
    const next = [...indexes].sort((a, b) => a - b).map((index) => ({
      index,
      key: keyOf(index),
      start: starts[index],
      size: sizeOf(index),
      ...index === foundIndex && { found: true }
    }));
    const same = next.length === snapshot.length && next.every(
      (item, i) => item.key === snapshot[i].key && item.start === snapshot[i].start && item.size === snapshot[i].size && item.index === snapshot[i].index && item.found === snapshot[i].found
    );
    if (same) {
      return false;
    }
    snapshot = next;
    return true;
  }
  function update() {
    if (!compute()) {
      return;
    }
    if (foundIndex !== -1 && !snapshot.some((item) => item.index === foundIndex)) {
      foundIndex = -1;
    }
    releaseSlots();
    find?.sync();
    for (const listener of [...listeners]) {
      listener();
    }
  }
  function setFound(index) {
    if (foundIndex === index) {
      return;
    }
    foundIndex = index;
    if (compute()) {
      for (const listener of [...listeners]) {
        listener();
      }
    }
  }
  const piecesOf = (index) => {
    const text = options.findable?.(index) ?? "";
    return typeof text === "string" ? [text] : [...text];
  };
  function adopt(index) {
    if (find) {
      return find.adopt(index);
    }
    const own = slots.get(index);
    if (!own || index >= options.count()) {
      return;
    }
    const plain = piecesOf(index);
    own.forEach((slot, part) => {
      if (slot && slot.el.textContent !== plain[part]) {
        slot.el.textContent = plain[part] ?? "";
      }
    });
  }
  function releaseSlots() {
    if (!slots.size) {
      return;
    }
    const shown = new Set(snapshot.map((item) => item.index));
    for (const [index, own] of slots) {
      if (shown.has(index)) {
        continue;
      }
      slots.delete(index);
      own.forEach((slot, part) => slot && find?.restore(index, part, slot.el));
    }
  }
  const host = {
    count: () => options.count(),
    pieces: piecesOf,
    horizontal: () => !!options.horizontal,
    scroller: () => scroller,
    items: () => snapshot,
    range: () => [windowFrom, windowTo],
    elements,
    slots,
    place(index) {
      layout();
      return { start: starts[index] + margin() - offset, size: sizeOf(index) };
    },
    reveal(index) {
      foundIndex = index;
      api.scrollToIndex(index, { align: "center", behavior: "instant" });
      if (!snapshot.some((item) => item.found)) {
        foundIndex = -1;
        setFound(index);
      }
    }
  };
  function record(el) {
    const index = measured.get(el);
    if (index === void 0) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const size = options.horizontal ? rect.width : rect.height;
    const key = keyOf(index);
    if (!size || sizes.get(key) === size) {
      return;
    }
    layout();
    const above = !!scroller && (starts[index] ?? 0) + margin() < offset && !(landed && !sizes.has(key));
    const change = size - sizeOf(index);
    sizes.set(key, size);
    if (index < starts.length) {
      for (let i = index + 1; i < starts.length; i++) {
        starts[i] += change;
      }
      total += change;
    }
    if (above && scroller) {
      if (options.horizontal) {
        scroller.scrollLeft += change;
      } else {
        scroller.scrollTop += change;
      }
      read();
      scrolled = false;
    }
    update();
  }
  function read() {
    if (!scroller) {
      return;
    }
    const next = options.horizontal ? scroller.scrollLeft : scroller.scrollTop;
    scrolled ||= next !== offset;
    offset = next;
    viewport = options.horizontal ? scroller.clientWidth : scroller.clientHeight;
  }
  const api = {
    /** The rows to render now, in order. Same array until something changes. */
    items() {
      compute();
      return snapshot;
    },
    /** The height, or width when horizontal, of every row together, for the box the rows sit in. */
    size() {
      layout();
      return total;
    },
    /** Calls `listener` whenever `items()` changes, until the returned function runs. */
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /**
     * Reads the scroller on every scroll and resize, until the returned
     * function runs. With `findable`, also adds the layers that keep rows
     * that aren't rendered findable.
     */
    connect(el, connectOptions = {}) {
      scroller = el;
      let connected = true;
      if (connectOptions.findable && options.findable) {
        void load().then(({ attachFindable: attachFindable2 }) => {
          if (!connected || find) {
            return;
          }
          find = attachFindable2(host, el);
          for (const index of slots.keys()) {
            adopt(index);
          }
        });
      }
      const done = () => {
        if (foundIndex === -1) {
          return;
        }
        find?.release();
        setFound(-1);
      };
      el.addEventListener("pointerdown", done);
      el.addEventListener("keydown", done);
      const endAim = () => aimed = void 0;
      for (const type of aimEnds) {
        el.addEventListener(type, endAim, { capture: true, passive: true });
      }
      const onScroll = () => {
        read();
        update();
      };
      el.addEventListener("scroll", onScroll, { passive: true });
      const view = el.ownerDocument.defaultView;
      const box = view?.ResizeObserver ? new view.ResizeObserver(onScroll) : void 0;
      box?.observe(el);
      onScroll();
      return () => {
        el.removeEventListener("scroll", onScroll);
        el.removeEventListener("pointerdown", done);
        el.removeEventListener("keydown", done);
        for (const type of aimEnds) {
          el.removeEventListener(type, endAim, { capture: true });
        }
        box?.disconnect();
        connected = false;
        find?.detach();
        find = void 0;
        if (scroller === el) {
          scroller = void 0;
        }
      };
    },
    /**
     * Measures a rendered row, now and whenever it resizes, until the returned
     * function runs. Call it from the row's ref. Fixed-size rows can skip it.
     */
    measure(index, el) {
      if (!el) {
        return () => {
        };
      }
      const first = !measured.has(el);
      const before = measured.get(el);
      if (before !== void 0 && before !== index && elements.get(before) === el) {
        elements.delete(before);
      }
      measured.set(el, index);
      elements.set(index, el);
      if (first) {
        const view = el.ownerDocument.defaultView;
        if (!resizes && view?.ResizeObserver) {
          resizes = new view.ResizeObserver((entries) => {
            for (const entry of entries) {
              resized.add(entry.target);
            }
            resizeFrame ||= view.requestAnimationFrame(() => {
              resizeFrame = 0;
              const rows = [...resized];
              resized.clear();
              rows.forEach(record);
            });
          });
        }
        resizes?.observe(el);
      }
      record(el);
      return () => {
        const shown = measured.get(el);
        measured.delete(el);
        if (shown !== void 0 && elements.get(shown) === el) {
          elements.delete(shown);
        }
        resizes?.unobserve(el);
      };
    },
    /** Scrolls so a row shows, measuring as it goes. */
    scrollToIndex(index, {
      align = "auto",
      behavior
    } = {}) {
      layout();
      if (!scroller || index < 0 || index >= starts.length) {
        return;
      }
      read();
      const start = starts[index] + margin();
      const size = sizeOf(index);
      let to = offset;
      if (align === "start") {
        to = start - margin();
      } else if (align === "end") {
        to = start + size - viewport;
      } else if (align === "center") {
        to = start + size / 2 - (viewport + margin()) / 2;
      } else if (start < offset + margin()) {
        to = start - margin();
      } else if (start + size > offset + viewport) {
        to = start + size - viewport;
      }
      const end = options.horizontal ? scroller.scrollWidth - scroller.clientWidth : scroller.scrollHeight - scroller.clientHeight;
      const target = Math.max(0, Math.min(to, end));
      if (target === offset) {
        return;
      }
      const smooth = behavior === "smooth" || behavior !== "instant" && scroller.ownerDocument.defaultView?.getComputedStyle(scroller).scrollBehavior === "smooth";
      scroller.scrollTo({
        [options.horizontal ? "left" : "top"]: target,
        behavior
      });
      read();
      scrolled = false;
      landed = false;
      aimed = smooth && Math.abs(offset - target) >= 1 ? target : void 0;
      update();
    },
    /** Reads the list again, like after its rows change without a scroll. Find in page sees the new text. */
    refresh() {
      dirty = true;
      read();
      update();
      if (find) {
        find.refresh();
      } else {
        for (const index of slots.keys()) {
          adopt(index);
        }
      }
    },
    /**
     * Renders a piece of a row's `findable` text into `el`, from the row's
     * ref, until the returned function runs. Render `el` empty: it holds the
     * very text find in page searches, so the browser highlights the match in
     * the row itself. `part` picks the piece when `findable` returns several.
     */
    findableText(index, el, part = 0) {
      if (!el) {
        return () => {
        };
      }
      const own = slots.get(index) ?? [];
      const token = ++tokens;
      own[part] = { el, token };
      slots.set(index, own);
      adopt(index);
      return () => {
        queueMicrotask(() => {
          const list = slots.get(index);
          if (list?.[part]?.token !== token) {
            return;
          }
          list[part] = void 0;
          if (!list.some(Boolean)) {
            slots.delete(index);
          }
          find?.restore(index, part, el);
        });
      };
    },
    /** Forgets every measured size, like after a change that resizes every row. */
    reset() {
      sizes.clear();
      api.refresh();
    }
  };
  return api;
}
export {
  createVirtualizer
};
