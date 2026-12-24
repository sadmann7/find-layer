import {
  scaleOf,
  viewEdgesOf
} from "./chunk-QPXFI75O.js";

// src/mouse-selection/index.ts
var DRAG_THRESHOLD = 3;
var STAND_IN_SIZE = 2e3;
var INTERACTIVE = "a[href],button,input,textarea,select,summary,label,[contenteditable]:not([contenteditable=false]),[draggable=true],[role=button],[role=link],[role=checkbox],[role=switch],[role=slider]";
var RTL_LETTER = /(?=\p{L})[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
function mouseSelection(host) {
  const {
    container,
    scrollElement,
    layer,
    rowAt,
    cellsOf,
    rowOf,
    sync,
    onStart
  } = host;
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const isWindow = scrollElement === win || scrollElement === doc.scrollingElement;
  const isWebKit = win.navigator.vendor === "Apple Computer, Inc.";
  const root = container.getRootNode() instanceof win.ShadowRoot ? container.getRootNode() : doc;
  let anchor;
  let unit;
  let start = { x: 0, y: 0 };
  let last = { x: 0, y: 0 };
  let isDragging = false;
  let frame = 0;
  let drawFrame = 0;
  let boxes = [];
  const positioned = /* @__PURE__ */ new Set();
  const drawn = /* @__PURE__ */ new Set();
  const viewEdges = () => viewEdgesOf(isWindow ? void 0 : scrollElement, win);
  function pointAt(x, y, isUnder = false) {
    const [top, bottom] = viewEdges();
    const inView = Math.max(top, Math.min(y, bottom - 1));
    const offset = inView - layer.getBoundingClientRect().top;
    const cells = cellsOf(rowAt(offset / scaleOf(layer)));
    if (!cells) return void 0;
    const range = doc.createRange();
    const rectOf = (node2, start3, end) => {
      range.setStart(node2, start3);
      range.setEnd(node2, end);
      return range.getBoundingClientRect();
    };
    const distanceTo = (rect) => Math.max(rect.left - x, x - rect.right, 0);
    let cell = cells[0];
    let nearest = Infinity;
    for (const next of cells) {
      if (next.end === next.start) continue;
      const distance = distanceTo(rectOf(next.node, next.start, next.end));
      if (distance <= nearest) [cell, nearest] = [next, distance];
    }
    const { node, start: start2 } = cell;
    const point = { node, offset: start2 };
    let previousLeft = -Infinity;
    let previousLine = Infinity;
    let line = Infinity;
    nearest = Infinity;
    for (const { segment, index } of new Intl.Segmenter().segment(
      node.data.slice(start2, cell.end)
    )) {
      const from = start2 + index;
      const rect = rectOf(node, from, from + segment.length);
      if (!rect.height) continue;
      const middle = rect.top + rect.height / 2;
      const isSameLine = (other) => Math.abs(middle - other) < rect.height / 2;
      if (!isSameLine(previousLine)) previousLeft = -Infinity;
      previousLine = middle;
      const distance = distanceTo(rect);
      if (isSameLine(line) ? distance < nearest : Math.abs(inView - middle) < Math.abs(inView - line)) {
        nearest = distance;
        line = middle;
        const isRtl = RTL_LETTER.test(segment) || rect.left < previousLeft && !/[\p{L}\p{N}]/u.test(segment);
        const isPastMiddle = x >= rect.left + rect.width / 2;
        point.offset = !isUnder && isPastMiddle !== isRtl ? from + segment.length : from;
        if (!distance && inView >= rect.top && inView < rect.bottom) break;
      }
      previousLeft = rect.left;
    }
    return point;
  }
  function spanAt(point, unit2) {
    const row = rowOf(point.node, point.offset);
    const cells = row === void 0 ? void 0 : cellsOf(row);
    if (!cells) return void 0;
    const ends = (from, to) => [
      { node: from.node, offset: from.start },
      { node: to.node, offset: to.end }
    ];
    if (unit2 === "row") return ends(cells[0], cells[cells.length - 1]);
    const cell = cells.find(
      (c) => c.node === point.node && c.start <= point.offset && point.offset <= c.end
    );
    if (!cell || cell.start === cell.end) return void 0;
    const words = new Intl.Segmenter(void 0, {
      granularity: "word"
    }).segment(cell.node.data.slice(cell.start, cell.end));
    const word = words.containing(
      Math.min(point.offset, cell.end - 1) - cell.start
    );
    const start2 = cell.start + word.index;
    const span = { node: cell.node, start: start2, end: start2 + word.segment.length };
    return ends(span, span);
  }
  function scrollTowards(y) {
    const [top, bottom] = viewEdges();
    const past = y < top ? y - top : y > bottom ? y - bottom : 0;
    if (!past) return false;
    const delta = Math.sign(past) * Math.min(60, Math.ceil(Math.abs(past) / 4));
    scrollElement.scrollBy({ top: delta, behavior: "instant" });
    sync();
    return true;
  }
  function textOf(range) {
    return groupsOf().filter((group) => range.intersectsNode(group)).map((group) => {
      const part = doc.createRange();
      part.selectNodeContents(group);
      if (group.contains(range.startContainer))
        part.setStart(range.startContainer, range.startOffset);
      if (group.contains(range.endContainer))
        part.setEnd(range.endContainer, range.endOffset);
      return part.toString();
    }).join("\n");
  }
  const isHidden = (el) => el.hidden && !el.style.contentVisibility;
  function draw(group) {
    drawFrame ||= win.requestAnimationFrame(restore);
    group.style.position = "relative";
    group.style.contain = "none";
    positioned.add(group);
    for (let el = group; el !== layer; el = el.parentElement) {
      if (!isHidden(el)) continue;
      el.style.contentVisibility = "visible";
      el.style.setProperty("display", "block", "important");
      drawn.add(el);
    }
  }
  const endsEmpty = (text) => !text || text.endsWith("\n");
  function standIn(groups) {
    drawFrame ||= win.requestAnimationFrame(restore);
    const makeBox = () => {
      const made = doc.createElement("div");
      made.style.cssText = "position:relative;height:0;white-space:pre";
      boxes.push(made);
      return made;
    };
    let box;
    let lines = [];
    let size = 0;
    const flush = () => {
      if (!lines.length) return;
      const block = doc.createElement("div");
      const text = lines.join("\n");
      block.textContent = endsEmpty(text) ? text + "\n" : text;
      box.append(block);
      lines = [];
      size = 0;
    };
    for (const group of groups) {
      let hidden;
      for (let el = group; el !== layer; el = el.parentElement)
        if (isHidden(el)) hidden = el;
      if (!hidden) {
        flush();
        box = void 0;
        draw(group);
        if (endsEmpty(group.textContent)) {
          const line = makeBox();
          line.textContent = "\n";
          group.after(line);
        }
        continue;
      }
      if (box?.parentElement !== hidden.parentElement) {
        flush();
        box = makeBox();
        hidden.before(box);
      }
      const text = group.textContent;
      lines.push(text);
      size += text.length;
      if (size >= STAND_IN_SIZE) flush();
    }
    flush();
  }
  function restore() {
    win.cancelAnimationFrame(drawFrame);
    drawFrame = 0;
    for (const box of boxes) box.remove();
    for (const el of positioned) el.style.position = el.style.contain = "";
    for (const el of drawn) el.style.contentVisibility = el.style.display = "";
    boxes = [];
    positioned.clear();
    drawn.clear();
    sync();
  }
  const groupsOf = () => Array.from(layer.querySelectorAll(".fl-group:not(.fl-ruler)"));
  const selected = () => {
    const selection = doc.getSelection();
    return selection?.rangeCount && layer.contains(selection.anchorNode) ? selection : void 0;
  };
  function stop() {
    anchor = void 0;
    isDragging = false;
    win.cancelAnimationFrame(frame);
    doc.removeEventListener("mousemove", onMouseMove);
    doc.removeEventListener("mouseup", stop);
    win.removeEventListener("blur", stop);
  }
  function extend() {
    if (anchor?.startContainer === layer) return stop();
    const point = anchor && pointAt(last.x, last.y, unit === "word");
    if (!anchor || !point) return;
    const [from, to] = (unit && spanAt(point, unit)) ?? [point, point];
    const selection = doc.getSelection();
    if (anchor.comparePoint(from.node, from.offset) < 0)
      selection?.setBaseAndExtent(
        anchor.endContainer,
        anchor.endOffset,
        from.node,
        from.offset
      );
    else
      selection?.setBaseAndExtent(
        anchor.startContainer,
        anchor.startOffset,
        to.node,
        to.offset
      );
  }
  function autoScroll() {
    if (!isDragging) return;
    if (scrollTowards(last.y)) extend();
    frame = win.requestAnimationFrame(autoScroll);
  }
  function onMouseMove(event) {
    if (!(event.buttons & 1)) return stop();
    last = { x: event.clientX, y: event.clientY };
    if (!isDragging) {
      if (Math.hypot(last.x - start.x, last.y - start.y) < DRAG_THRESHOLD)
        return;
      isDragging = true;
      frame = win.requestAnimationFrame(autoScroll);
    }
    extend();
  }
  function onMouseDown(event) {
    stop();
    const path = event.composedPath();
    const target = path[0];
    if (event.button !== 0 || event.ctrlKey || event.defaultPrevented || !path.includes(container))
      return;
    const elements = path.filter(
      (node) => node.nodeType === 1
    );
    if (elements.some((el) => el.matches(INTERACTIVE))) return;
    const inside = elements.slice(0, elements.indexOf(container));
    if (inside.some((el) => el.querySelector(":scope > .fl-layer"))) return;
    if (target === container && isOnScrollbar(event)) return;
    if (Array.from(target.childNodes).some(
      (node) => node.nodeType === 3 && node.data.trim()
    ))
      return;
    const press = () => pointAt(event.clientX, event.clientY, event.detail === 2);
    if (!press()) return;
    event.preventDefault();
    moveFocus(elements);
    const point = press();
    if (!point) return;
    onStart();
    const selection = event.shiftKey ? selected() : void 0;
    const extended = selection?.anchorNode === layer ? void 0 : selection;
    unit = void 0;
    anchor = doc.createRange();
    if (extended) anchor.setStart(extended.anchorNode, extended.anchorOffset);
    else anchor.setStart(point.node, point.offset);
    anchor.collapse(true);
    start = last = { x: event.clientX, y: event.clientY };
    doc.addEventListener("mousemove", onMouseMove);
    doc.addEventListener("mouseup", stop);
    win.addEventListener("blur", stop);
    if (extended) return extend();
    doc.getSelection()?.collapse(point.node, point.offset);
    if (event.detail < 2) return;
    unit = event.detail === 2 ? "word" : "row";
    const span = spanAt(point, unit);
    if (!span) return;
    anchor.setStart(span[0].node, span[0].offset);
    anchor.setEnd(span[1].node, span[1].offset);
    extend();
  }
  function isOnScrollbar(event) {
    const rect = container.getBoundingClientRect();
    const x = (event.clientX - rect.left) / scaleOf(container, "width") - container.clientLeft;
    const y = (event.clientY - rect.top) / scaleOf(container) - container.clientTop;
    return x < 0 || y < 0 || x >= container.clientWidth || y >= container.clientHeight;
  }
  function moveFocus(elements) {
    const focusable = elements.find((el) => el.matches("[tabindex]"));
    if (focusable) focusable.focus({ preventScroll: true });
    else doc.activeElement?.blur();
  }
  function outermost() {
    let node = layer;
    for (; ; ) {
      const root2 = node.getRootNode();
      if (!(root2 instanceof win.ShadowRoot)) return node;
      node = root2.host;
    }
  }
  function selectedRange(selection) {
    const own = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : void 0;
    if (root === doc || own && root.contains(own.commonAncestorContainer))
      return own;
    if (selection.type === "Caret") return void 0;
    if (own && !own.collapsed && !own.intersectsNode(outermost()))
      return void 0;
    const range = doc.createRange();
    range.selectNodeContents(root);
    const ends = selection.getComposedRanges?.({
      shadowRoots: [root]
    })[0];
    if (ends && root.contains(ends.startContainer))
      range.setStart(ends.startContainer, ends.startOffset);
    if (ends && root.contains(ends.endContainer))
      range.setEnd(ends.endContainer, ends.endOffset);
    return range;
  }
  function onSelectStart(event) {
    const groups = groupsOf();
    if (event.target !== doc.body || !groups.length) return;
    draw(groups[0]);
    draw(groups[groups.length - 1]);
  }
  function onCopy(event) {
    if (event.composedPath()[0].matches?.("input,textarea")) return;
    const selection = doc.getSelection();
    if (event.defaultPrevented || !event.clipboardData || !selection) return;
    if (drawFrame) restore();
    const groups = groupsOf();
    if (!groups.length) return;
    const range = selectedRange(selection);
    if (!range || range.collapsed || !range.intersectsNode(layer)) return;
    if (root === doc) {
      const first = groups[0];
      const last2 = groups[groups.length - 1];
      draw(first);
      draw(last2);
      const isClipped = (text) => !!text && selection.containsNode(text, true) && !range.intersectsNode(text);
      if (isClipped(first.firstChild)) range.setStart(first, 0);
      if (isClipped(last2.lastChild)) range.setEnd(last2, last2.childNodes.length);
    }
    const ends = [range.startContainer, range.endContainer].filter(
      (node) => layer.contains(node)
    );
    if (ends.length === 2) {
      event.clipboardData.setData("text/plain", textOf(range));
      event.preventDefault();
      return;
    }
    const covered = groups.filter((group) => range.intersectsNode(group));
    for (const group of covered)
      if (ends.some((node) => group.contains(node))) draw(group);
    standIn(covered);
    if (!isWebKit || root !== doc || !ends.length) return;
    const { focusNode, focusOffset } = selection;
    if (focusNode) selection.extend(focusNode, focusOffset);
  }
  root.addEventListener("mousedown", onMouseDown);
  doc.addEventListener("copy", onCopy);
  if (isWebKit) doc.addEventListener("selectstart", onSelectStart);
  return () => {
    stop();
    root.removeEventListener("mousedown", onMouseDown);
    doc.removeEventListener("copy", onCopy);
    doc.removeEventListener("selectstart", onSelectStart);
  };
}
export {
  mouseSelection
};
