// src/core/ghost-selection.ts
function clearGhostSelection(doc) {
  const selection = doc.getSelection();
  if (selection?.type !== "Range" || !selection.rangeCount) return;
  const { collapsed, startContainer, startOffset } = selection.getRangeAt(0);
  if (!collapsed || selection.toString()) return;
  const at = startContainer.childNodes[startOffset];
  if (at?.shadowRoot || startContainer.shadowRoot) return;
  selection.removeAllRanges();
}

// src/core/scale.ts
function scaleOf(el, side = "height") {
  const rect = el.getBoundingClientRect();
  const x = rect.width / el.offsetWidth || 1;
  const y = rect.height / el.offsetHeight || 1;
  const [size, scale] = side === "width" ? [el.offsetWidth, x] : [el.offsetHeight, y];
  if (el.offsetWidth && el.offsetHeight && (x > y * 2 || y > x * 2)) return 1;
  return Math.abs(scale - 1) * size >= 1 ? scale : 1;
}
function scrollerScale(layer, scroller) {
  return scroller && scaleOf(layer) !== 1 ? scaleOf(scroller) : 1;
}
function viewportOf(container, layer, scroller, win) {
  if (scroller === container)
    return { top: scroller.scrollTop, height: scroller.clientHeight, scale: 1 };
  const own = scaleOf(layer);
  const outer = scrollerScale(layer, scroller);
  const top = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop * outer : 0;
  const height = scroller ? scroller.clientHeight * outer : win.innerHeight;
  return {
    top: (top - container.getBoundingClientRect().top) / own,
    height: height / own,
    scale: own / outer
  };
}
function viewEdgesOf(scroller, win) {
  if (!scroller) return [0, win.innerHeight];
  const scale = scaleOf(scroller);
  const top = scroller.getBoundingClientRect().top + scroller.clientTop * scale;
  return [top, top + scroller.clientHeight * scale];
}

// src/core/styles.ts
var sheets = /* @__PURE__ */ new WeakMap();
function injectStyles(container, id, css) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const root = container.getRootNode();
  const shadow = win?.ShadowRoot && root instanceof win.ShadowRoot ? root : void 0;
  if ((shadow ?? doc).getElementById(id)) return;
  if (shadow && win && "adoptedStyleSheets" in shadow && typeof win.CSSStyleSheet?.prototype.replaceSync === "function") {
    try {
      let own = sheets.get(doc);
      if (!own) sheets.set(doc, own = /* @__PURE__ */ new Map());
      let sheet = own.get(id);
      if (!sheet) {
        sheet = new win.CSSStyleSheet();
        sheet.replaceSync(css);
        own.set(id, sheet);
      }
      if (!shadow.adoptedStyleSheets.includes(sheet)) {
        shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
      }
      return;
    } catch {
    }
  }
  const style = doc.createElement("style");
  style.id = id;
  style.textContent = css;
  const parent = shadow ?? doc.head;
  parent.append(style);
}

// src/core/support.ts
function supportsUntilFound() {
  return typeof HTMLElement !== "undefined" && "onbeforematch" in HTMLElement.prototype;
}
function isBlinkFind(win) {
  return supportsUntilFound() && win.navigator.vendor !== "Apple Computer, Inc." && !!win.CSS?.supports?.("selector(::search-text)");
}

// src/wrap/drag.ts
var FIELD = "input,textarea,select,[contenteditable]";
var startOf = (range) => [
  range.startContainer,
  range.startOffset
];
var endOf = (range) => [range.endContainer, range.endOffset];
var hasOwnText = (el) => Array.from(el?.childNodes ?? []).some(
  (node) => node.nodeType === 3 && node.data.trim()
);
function selectionIn(root) {
  const { getSelection } = root;
  return getSelection ? getSelection.call(root) : root.ownerDocument.getSelection();
}
function followDrag(host) {
  const { container, layer, pane, rowAtY, rowElementOf, viewEdges } = host;
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const root = layer.getRootNode();
  let press;
  let selectStart;
  let pointer;
  let frame = 0;
  const isInApp = (node) => container.contains(node) && !layer.contains(node);
  const isAppPoint = (target, node) => isInApp(target) || isInApp(node) || !layer.contains(target) && layer.contains(node);
  function edgeOf(row, isEnd, isBlank2 = false) {
    const { SHOW_TEXT, FILTER_ACCEPT, FILTER_SKIP } = NodeFilter;
    const walker = doc.createTreeWalker(
      layer,
      SHOW_TEXT,
      (node) => node.nodeValue.trim() ? FILTER_ACCEPT : FILTER_SKIP
    );
    walker.currentNode = row;
    const own = isEnd ? walker.lastChild() : walker.firstChild();
    walker.currentNode = row;
    const before = isBlank2 || !own ? walker.previousNode() : null;
    const text = before ?? own ?? walker.nextNode();
    if (!text) return [row, 0];
    return [text, before || own && isEnd ? text.nodeValue.length : 0];
  }
  const isBlank = (row) => !row.offsetHeight || !row.textContent.trim();
  function caretAt(x, y) {
    const shadowRoots = root === doc ? [] : [root];
    const caret = doc.caretPositionFromPoint?.(x, y, { shadowRoots });
    if (caret) return [caret.offsetNode, caret.offset];
    const range = doc.caretRangeFromPoint?.(x, y);
    return range ? startOf(range) : void 0;
  }
  function textAt({ clientX, clientY }) {
    const [top, bottom] = viewEdges();
    const y = Math.max(top, Math.min(clientY, bottom - 1));
    const row = rowAtY(y);
    if (!row) return void 0;
    const box = row.getBoundingClientRect();
    const { pointerEvents, direction } = win.getComputedStyle(row);
    if (pointerEvents === "none" || row.closest("[hidden]")) return void 0;
    if (isBlank(row)) return edgeOf(row, false, true);
    if (y < box.top || y >= box.bottom) return edgeOf(row, y >= box.top);
    const x = Math.max(box.left + 1, Math.min(clientX, box.right - 1));
    const caret = caretAt(x, y);
    if (caret && row.contains(caret[0])) return caret;
    const isRight = x > (box.left + box.right) / 2;
    return edgeOf(row, isRight === (direction === "ltr"));
  }
  function rangeAt(point, clicks) {
    if (!point) return void 0;
    const range = doc.createRange();
    range.setStart(...point);
    const row = rowElementOf(point[0]);
    if (clicks > 2) {
      range.setStart(...edgeOf(row, false));
      range.setEnd(...edgeOf(row, true));
    }
    if (clicks !== 2) return range;
    const [node, offset] = point;
    const word = new Intl.Segmenter(void 0, { granularity: "word" }).segment(node.nodeValue ?? "").containing(offset);
    if (word?.isWordLike) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word.segment.length);
    }
    return range;
  }
  function select(selection, anchor, focus) {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    const now = [anchorNode, anchorOffset, focusNode, focusOffset];
    if ([...anchor, ...focus].some((value, i) => value !== now[i]))
      selection.setBaseAndExtent(...anchor, ...focus);
  }
  function correct() {
    const selection = selectionIn(root);
    if (!press || selection?.rangeCount !== 1) return;
    const { event, target } = press;
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    if (event.defaultPrevented || selectStart?.defaultPrevented) return;
    if (!selectStart && (!event.shiftKey || selection.isCollapsed)) return;
    if (focusNode === press.before?.[0] && focusOffset === press.before[1])
      return;
    if (press.isInApp === void 0) {
      press.isInApp = isInApp(target) || isInApp(anchorNode) || target.contains(container) && layer.contains(anchorNode);
      if (isInApp(anchorNode)) press.own = [anchorNode, anchorOffset];
      if (!press.isInApp)
        press.text = !layer.contains(anchorNode) ? void 0 : event.detail > 1 ? selection.getRangeAt(0).cloneRange() : rangeAt([anchorNode, anchorOffset], 1);
    }
    const over = root.elementFromPoint(pointer.clientX, pointer.clientY);
    const { text, own } = press;
    const isInside = container.contains(over);
    const isDrag = !event.shiftKey;
    const isOwn = !!text || layer.contains(anchorNode);
    if (isDrag && !isOwn && anchorNode.parentElement?.closest(".fl-layer"))
      return;
    const isPast = press.isInChat && !isInside && isDrag && !!text;
    const isOverApp = isPast || isAppPoint(over, focusNode);
    const hasMoved = text && rowElementOf(anchorNode) !== rowElementOf(text.startContainer);
    if (!isOverApp && !press.isInApp && !hasMoved) return;
    let focus = isOverApp || layer.contains(over) ? textAt(pointer) : [focusNode, focusOffset];
    if (focus?.[0].getRootNode() !== root) return;
    if (text?.startContainer === layer) return;
    if (!text) {
      if (press.isInApp) return;
      if (focus[0] !== focusNode || focus[1] !== focusOffset)
        selection.extend(...focus);
      return;
    }
    const side = text.comparePoint(...focus);
    if ((!side || target === over) && (hasOwnText(target) || hasOwnText(over)) && own && // Firefox can end on the container, before every message.
    focusNode !== container && (isInside || isInApp(focusNode)) && (anchorNode === own[0] || isInApp(focusNode))) {
      if (anchorNode !== own[0])
        select(selection, own, [focusNode, focusOffset]);
      return;
    }
    if (!side) return select(selection, startOf(text), endOf(text));
    const row = event.detail > 2 && rowElementOf(focus[0]);
    if (row) focus = edgeOf(row, side > 0);
    select(selection, side < 0 ? endOf(text) : startOf(text), focus);
  }
  function follow() {
    correct();
    frame = win.requestAnimationFrame(follow);
  }
  function stop() {
    win.cancelAnimationFrame(frame);
    toggleDrag("removeEventListener");
  }
  function onMouseMove(event) {
    correct();
    pointer = event;
    if (!(event.buttons & 1)) stop();
  }
  function onMouseUp(event) {
    pointer = event;
    correct();
    stop();
  }
  function onSelectStart(event) {
    selectStart = event;
  }
  function onMouseDown(event) {
    stop();
    if (event.button) return;
    const target = event.target;
    selectStart = void 0;
    pointer = event;
    if (target.closest(FIELD)) {
      press = void 0;
      return;
    }
    if (event.shiftKey) {
      const selection = selectionIn(root);
      const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
      press = { target, text: void 0, ...press, event };
      press.before = focusNode ? [focusNode, focusOffset] : void 0;
      press.isInApp = isInApp(anchorNode);
      if (!press.isInApp) {
        press.own = void 0;
        if (!layer.contains(anchorNode)) press.text = void 0;
        else if (press.text?.comparePoint(anchorNode, anchorOffset) !== 0)
          press.text = rangeAt([anchorNode, anchorOffset], 1);
      }
    } else {
      const isNear = isInApp(target) || target.contains(container);
      const row = rowAtY(event.clientY);
      const clicks = hasOwnText(target) || row && isBlank(row) ? 1 : event.detail;
      const text = isNear ? rangeAt(textAt(event), clicks) : void 0;
      const isInChat = container.contains(target) || pane.contains(target);
      press = { event, target, text, isInChat };
    }
    toggleDrag("addEventListener");
    frame = win.requestAnimationFrame(follow);
  }
  function toggleDrag(method) {
    root[method]("selectstart", onSelectStart, true);
    win[method]("mousemove", onMouseMove, true);
    win[method]("mouseup", onMouseUp, true);
    win[method]("dragstart", stop, true);
  }
  root.addEventListener("mousedown", onMouseDown, true);
  return () => {
    stop();
    root.removeEventListener("mousedown", onMouseDown, true);
  };
}

// src/wrap/edit.ts
function editText(node, next) {
  const old = node.data;
  if (old === next) return;
  const max = Math.min(old.length, next.length);
  let start = 0;
  while (start < max && old[start] === next[start]) start++;
  let end = 0;
  while (end < max - start && old[old.length - 1 - end] === next[next.length - 1 - end])
    end++;
  node.replaceData(
    start,
    old.length - start - end,
    next.slice(start, next.length - end)
  );
}
function editAttributes(el, next) {
  for (const { name } of Array.from(el.attributes))
    if (!next.hasAttribute(name)) el.removeAttribute(name);
  for (const { name, value } of next.attributes)
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
function editChildren(parent, next, isInUse) {
  const old = Array.from(parent.childNodes);
  const fresh = Array.from(next);
  let start = 0;
  while (start < old.length && start < fresh.length && old[start].isEqualNode(fresh[start]))
    start++;
  let oldEnd = old.length;
  let end = fresh.length;
  while (oldEnd > start && end > start && old[oldEnd - 1].isEqualNode(fresh[end - 1])) {
    oldEnd--;
    end--;
  }
  const after = old[oldEnd] ?? null;
  const take = (node) => isInUse ? parent.ownerDocument.importNode(node, true) : node;
  for (let i = start; i < Math.max(oldEnd, end); i++) {
    const was = i < oldEnd ? old[i] : void 0;
    const now = i < end ? fresh[i] : void 0;
    if (!was) parent.insertBefore(take(now), after);
    else if (!now) parent.removeChild(was);
    else if (was.nodeName !== now.nodeName) parent.replaceChild(take(now), was);
    else if (was.nodeType === 3) editText(was, now.data);
    else if (was.nodeType === 1) {
      editAttributes(was, now);
      editChildren(was, now.childNodes, isInUse);
    }
  }
}

// src/wrap/index.ts
var BLOCK_SIZE = 100;
var KEPT_SELECTION_ROWS = 500;
var SETTLE_MS = 500;
var LAND_MS = 150;
var HOLD_MS = 1e3;
var STYLE_ID = "find-layer-wrap-styles";
var wrapCss = `
.fl-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none}
.fl-block{position:absolute;left:0;right:0;contain:layout;pointer-events:auto}
.fl-block:focus{outline:none}
.fl-block>.fl-row{position:absolute;left:0;right:0}
.fl-block[hidden]>.fl-row,.fl-copy>.fl-block,.fl-copy>.fl-block>.fl-row{position:static}
.fl-block[hidden] *,.fl-row[hidden],.fl-row[hidden] *{text-wrap:nowrap!important}
.fl-block[hidden]{-webkit-text-size-adjust:100%;text-size-adjust:100%}
`;
function warnHeight(index, app, own) {
  console.warn(
    `find-layer: row ${index} is ${Math.round(app)}px tall in the list but ${Math.round(own)}px in the text layer, so Find can highlight the wrong place. Return the markup the app draws from getText, and give getRowClass the same font, padding and width.`
  );
}
var warnInDev;
try {
  if (true) warnInDev = warnHeight;
} catch {
}
function topOf(row) {
  return parseFloat(row.parentElement.style.top) + parseFloat(row.style.top);
}
function wrapText(options) {
  const {
    container,
    scrollElement,
    getText,
    getRowClass,
    getRowId,
    setRowSize,
    onReveal,
    overscan = 3,
    rowHeight = 24,
    getRowStart: rowStart = (i) => i * rowHeight,
    getRowSize: rowSize = () => rowHeight
  } = options;
  const doc = container.ownerDocument;
  const win = doc.defaultView ?? window;
  const isWindow = scrollElement === win || scrollElement === doc.scrollingElement;
  const scroller = isWindow ? doc.scrollingElement : scrollElement;
  const reaches = supportsUntilFound();
  const isWebKit = reaches && win.navigator.vendor === "Apple Computer, Inc.";
  const hiddenValue = reaches ? "until-found" : "";
  let count = options.count;
  let blocks = [];
  let blockOf = /* @__PURE__ */ new WeakMap();
  const shown = /* @__PURE__ */ new Set();
  const oversized = /* @__PURE__ */ new Set();
  let held = /* @__PURE__ */ new WeakSet();
  let measured = /* @__PURE__ */ new WeakSet();
  let pinned;
  let revealed;
  let anchor;
  let topRow;
  let lastPlace;
  let aimed;
  let landTimer;
  let matchBlock;
  let lastRevealAt = -Infinity;
  let settleTimer;
  let hasWarnedTall = false;
  let warn = warnInDev;
  let width = 0;
  let isDestroyed = false;
  if (options.injectStyles !== false) injectStyles(container, STYLE_ID, wrapCss);
  const layer = doc.createElement("div");
  layer.className = "fl-layer";
  if (options.ariaHidden) layer.setAttribute("aria-hidden", "true");
  container.append(layer);
  const blockTemplate = doc.createElement("div");
  blockTemplate.className = "fl-block";
  blockTemplate.setAttribute("hidden", hiddenValue);
  const rowTemplate = doc.createElement("div");
  function setHidden(el, isHidden) {
    restoreCopy?.();
    if (el.hasAttribute("hidden") === isHidden) return;
    if (isHidden) el.setAttribute("hidden", hiddenValue);
    else el.removeAttribute("hidden");
  }
  function contentOf(index) {
    const text = getText(index);
    return typeof text === "string" || "nodeType" in text ? text : text.join("	");
  }
  function hasRendered(node) {
    const el = node;
    const waiting = ":not(:defined)";
    return node.ownerDocument === doc && !el.matches?.(waiting) && !el.querySelector?.(waiting);
  }
  function nameRow(row, index) {
    const name = getRowClass?.(index);
    row.className = name ? `fl-row ${name}` : "fl-row";
    if (getRowId) row.id = getRowId(index);
  }
  function makeRow(index) {
    const row = rowTemplate.cloneNode(false);
    nameRow(row, index);
    const content = contentOf(index);
    row.append(
      typeof content === "string" ? content : doc.importNode(content, true)
    );
    return row;
  }
  function makeRows(from, to) {
    const fragment = doc.createDocumentFragment();
    for (let i = from; i < to; i++) fragment.append(makeRow(i));
    return fragment;
  }
  function addBlocks(from, to, at) {
    const before = blocks[at]?.el ?? null;
    const fragment = doc.createDocumentFragment();
    const added = [];
    for (let first = from; first < to; first += BLOCK_SIZE) {
      const end = Math.min(to, first + BLOCK_SIZE);
      const el = blockTemplate.cloneNode(false);
      el.append(makeRows(first, end));
      const block = { el, first, count: end - first };
      blockOf.set(el, block);
      added.push(block);
      fragment.append(el);
    }
    layer.insertBefore(fragment, before);
    blocks = blocks.slice(0, at).concat(added, blocks.slice(at));
    return added.length;
  }
  function build() {
    layer.replaceChildren();
    blocks = [];
    blockOf = /* @__PURE__ */ new WeakMap();
    measured = /* @__PURE__ */ new WeakSet();
    shown.clear();
    oversized.clear();
    pinned = revealed = anchor = aimed = matchBlock = void 0;
    addBlocks(0, count, 0);
    resize();
  }
  function blockIndexAt(index) {
    let lo = 0;
    let hi = blocks.length - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (blocks[mid].first <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  function rowElement(index) {
    const block = blocks[blockIndexAt(index)];
    return block.el.children[index - block.first];
  }
  function rowElementOf(node) {
    if (!node || !layer.contains(node)) return void 0;
    const el = node.nodeType === 1 ? node : node.parentElement;
    let row = el?.closest(".fl-row");
    while (row && !blockOf.has(row.parentElement))
      row = row.parentElement.closest(".fl-row");
    return row ?? void 0;
  }
  function indexOf(row) {
    const block = blockOf.get(row.parentElement);
    return block.first + Array.prototype.indexOf.call(block.el.children, row);
  }
  function rowOf(node) {
    const row = rowElementOf(node);
    return row && indexOf(row);
  }
  function ownHeight(row) {
    const style = win.getComputedStyle(row);
    const parts = [style.marginTop, style.marginBottom];
    const zoom = row.currentCSSZoom || 1;
    const exactOf = (el) => el.getBoundingClientRect().height / zoom + 0.01;
    let height = exactOf(row);
    if (Math.abs(exactOf(layer) - layer.offsetHeight) >= 2) {
      height = 0;
      parts.push(style.height);
      if (style.boxSizing !== "border-box")
        parts.push(
          style.paddingTop,
          style.paddingBottom,
          style.borderTopWidth,
          style.borderBottomWidth
        );
    } else if (Math.abs(height - row.offsetHeight) >= 1)
      height = row.offsetHeight;
    for (const part of parts) height += parseFloat(part) || 0;
    return Math.round(height);
  }
  function resize() {
    const height = count ? rowStart(count - 1) + rowSize(count - 1) : 0;
    const last = aimed?.el.lastElementChild;
    const end = last ? topOf(last) + ownHeight(last) : 0;
    layer.style.height = `${Math.max(height, end)}px`;
  }
  function placeBlock({ el, first }) {
    const base = rowStart(first);
    el.style.top = `${base}px`;
    let i = first;
    for (const row of el.children)
      row.style.top = `${rowStart(i++) - base}px`;
  }
  function showBlock(block) {
    if (!shown.has(block)) placeBlock(block);
    shown.add(block);
    setHidden(block.el, false);
  }
  function hideBlock(block) {
    shown.delete(block);
    setHidden(block.el, true);
    for (const row of block.el.children) setHidden(row, false);
  }
  const viewport = () => viewportOf(container, layer, isWindow ? void 0 : scroller, win);
  const isNear = (a, b) => Math.abs(a - b) <= 0.5;
  function scrollBy(top) {
    if (!isNear(top, 0)) scroller.scrollBy({ top, behavior: "instant" });
  }
  function scrollToTop(top) {
    for (let pass = 0; pass < 2; pass++) {
      const view = viewport();
      scrollBy((top - view.top) * view.scale);
    }
  }
  function rowAt(y) {
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (rowStart(mid) <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  function lastRowAt(bottom) {
    const endOf2 = (i2) => rowStart(i2) + rowSize(i2);
    let i = rowAt(bottom);
    if (i < count - 1 && endOf2(i) < bottom) i++;
    while (i > 0 && endOf2(i - 1) >= bottom) i--;
    return i;
  }
  function selectedRange() {
    const selection = doc.getSelection();
    if (!selection?.rangeCount) return void 0;
    const root = layer.getRootNode();
    if (isWebKit && root instanceof win.ShadowRoot)
      return selection.getComposedRanges({ shadowRoots: [root] })[0];
    return selection.getRangeAt(0);
  }
  function selectedRows() {
    const range = selectedRange();
    if (!range) return void 0;
    const start = rowOf(range.startContainer);
    const end = rowOf(range.endContainer);
    const from = start ?? end;
    if (from === void 0) return void 0;
    return [from, end ?? from];
  }
  function selectedMatch(block) {
    const range = selectedRange();
    if (!range || range.collapsed || !block.el.contains(range.startContainer))
      return void 0;
    const row = rowElementOf(range.startContainer);
    if (!row) return void 0;
    return { row, range: copyRange(range) };
  }
  function copyRange(range) {
    const live = doc.createRange();
    live.setStart(range.startContainer, range.startOffset);
    live.setEnd(range.endContainer, range.endOffset);
    return live;
  }
  function sync() {
    if (isDestroyed || !count) return;
    const view = viewport();
    const from = Math.max(0, rowAt(view.top) - overscan);
    const to = Math.min(count - 1, lastRowAt(view.top + view.height) + overscan);
    if (pinned && !revealed) {
      const index = indexOf(pinned);
      if (index >= from && index <= to) pinned = void 0;
    }
    const pin = pinned ? indexOf(pinned) : -1;
    const selected = selectedRows();
    const isLong = selected && selected[1] - selected[0] > KEPT_SELECTION_ROWS;
    const isSelected = (i) => !!selected && (isLong ? i === selected[0] || i === selected[1] : i >= selected[0] && i <= selected[1]);
    for (const block of shown) {
      const last = block.first + block.count - 1;
      const isKept = block.first <= to && last >= from || pin >= block.first && pin <= last || block === revealed?.block || !!selected && selected[0] <= last && selected[1] >= block.first;
      if (!isKept) hideBlock(block);
    }
    for (let k = blockIndexAt(from); k < blocks.length; k++) {
      if (blocks[k].first > to) break;
      showBlock(blocks[k]);
    }
    for (const block of shown) {
      if (block === revealed?.block && !revealed.row) continue;
      let i = block.first;
      for (const child of block.el.children) {
        const row = child;
        const isInView = i >= from && i <= to;
        const isKept = isInView || i === pin || isSelected(i) && !row.hasAttribute("hidden");
        setHidden(row, !isKept);
        i++;
      }
    }
    for (const block of oversized) if (canSplit(block)) splitBlock(block);
    scheduleSettle();
  }
  function reportSizes(first, rows) {
    const sizes = rows.map(ownHeight);
    if (!setRowSize) return sizes;
    let hasChanged = false;
    for (let j = rows.length - 1; j >= 0; j--) {
      if (measured.has(rows[j])) continue;
      if (Math.abs(sizes[j] - rowSize(first + j)) < 1) continue;
      setRowSize(first + j, sizes[j]);
      hasChanged = true;
    }
    if (hasChanged) place();
    return sizes;
  }
  function place() {
    resize();
    for (const block of shown) if (block !== aimed) placeBlock(block);
  }
  function openBlock(block) {
    showBlock(block);
    const rows = Array.from(block.el.children);
    for (const row of rows) setHidden(row, false);
    const sizes = reportSizes(block.first, rows);
    let bottom = -Infinity;
    rows.forEach((row, j) => {
      const top = Math.max(bottom, parseFloat(row.style.top));
      row.style.top = `${top}px`;
      bottom = top + sizes[j];
    });
  }
  function openRow(row) {
    const block = blockOf.get(row.parentElement);
    showBlock(block);
    setHidden(row, false);
    reportSizes(indexOf(row), [row]);
  }
  function openUnselected(block) {
    const last = block.first + block.count - 1;
    const { top, height } = viewport();
    const before = rowStart(block.first);
    const isNear2 = before < top + height && rowStart(last) + rowSize(last) > top;
    const previous = blocks[blocks.indexOf(block) - 1];
    if (previous && setRowSize) openBlock(previous);
    openBlock(block);
    const start = rowStart(block.first);
    const next = isNear2 ? top + start - before : (start + rowStart(last) + rowSize(last) - height) / 2;
    if (!setRowSize) {
      aimed = block;
      resize();
    }
    scrollToTop(next);
  }
  function land() {
    if (!aimed || isDestroyed) return;
    const row = rowInMiddle(aimed);
    aimed = void 0;
    if (!row || isOutside(row.getBoundingClientRect())) {
      revealed = void 0;
      return place();
    }
    lastRevealAt = performance.now();
    holdRevealed(row);
  }
  function rowInMiddle(block) {
    const view = viewport();
    const middle = view.top + view.height / 2;
    let row;
    for (const child of block.el.children) {
      const next = child;
      if (row && topOf(next) > middle) break;
      row = next;
    }
    return row;
  }
  function holdRevealed(row) {
    revealed = void 0;
    if (!row) return;
    pinned = row;
    hold(row);
  }
  function startReveal(block, row) {
    revealed = { block, row };
    matchBlock = block;
    held = new WeakSet([block]);
    pinned = row;
    anchor = aimed = void 0;
    clearTimeout(landTimer);
    lastRevealAt = performance.now();
  }
  function finishReveal({ block, row }) {
    onReveal?.({
      row: row && indexOf(row),
      groupStart: block.first,
      groupCount: block.count
    });
    win.requestAnimationFrame(showMatch);
    scheduleSettle();
  }
  function onBeforeMatch(event) {
    const target = event.target;
    const block = blockOf.get(target.closest(".fl-block"));
    if (!block) return;
    const row = rowElementOf(target) ?? selectedMatch(block)?.row;
    startReveal(block, row);
    if (isWebKit && !selectedMatch(block)) openUnselected(block);
    else if (!isWebKit || !row) {
      if (target === block.el) openBlock(block);
      else openRow(row);
    }
    finishReveal({ block, row });
  }
  function onNativeScroll() {
    if (aimed) {
      clearTimeout(landTimer);
      landTimer = setTimeout(land, LAND_MS);
      return;
    }
    if (!revealed) return;
    const { block } = revealed;
    const match = selectedMatch(block);
    if (isWebKit && !match) return;
    holdRevealed(match?.row ?? revealed.row ?? rowInMiddle(block));
  }
  function hold(row) {
    anchor = { row, y: topOf(row) - viewport().top };
    notePlace();
    place();
    holdAnchor();
  }
  function readPlace() {
    const { scrollTop, clientHeight, scrollHeight } = scroller;
    const index = rowOf(topRow) || 0;
    const start = rowStart(index) - viewport().top;
    const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1;
    const end = start + rowSize(index);
    return [scrollTop, scrollTop, start, end, isAtEnd ? 0 : NaN];
  }
  function notePlace(corrected = 0) {
    topRow = rowElement(rowAt(viewport().top));
    lastPlace = readPlace();
    lastPlace[1] += corrected;
  }
  function holdAnchor() {
    if (!anchor || performance.now() - lastRevealAt > HOLD_MS) return;
    const { row, y } = anchor;
    const index = indexOf(row);
    if (!readPlace().some((at, i) => isNear(at, lastPlace[i]))) {
      const isOnTheWay = (y > viewport().height || y < -rowSize(index)) && Math.abs(topOf(row) - viewport().top) < Math.abs(y);
      anchor = void 0;
      if (isOnTheWay) hold(row);
      return;
    }
    const { scrollTop } = scroller;
    let offset = -y;
    if (!setRowSize && rowSize(index) < ownHeight(row) - 1)
      offset = Math.min(offset, rowSize(index) / 2);
    scrollToTop(rowStart(index) + offset);
    const corrected = scroller.scrollTop - scrollTop;
    if (corrected || !isNear(scrollTop, lastPlace[0])) notePlace(corrected);
  }
  const viewEdges = () => viewEdgesOf(isWindow ? void 0 : scroller, win);
  function center(target) {
    for (let pass = 0; pass < 2; pass++) {
      const [top, bottom] = viewEdges();
      const box = target.getBoundingClientRect();
      scrollBy(
        (box.top + box.bottom - top - bottom) / 2 / scrollerScale(layer, isWindow ? void 0 : scroller)
      );
    }
  }
  function isOutside(box) {
    const [top, bottom] = viewEdges();
    return box.bottom <= top || box.top >= bottom;
  }
  function showRange(row, range) {
    const [top, bottom] = viewEdges();
    const box = range.getBoundingClientRect();
    if (box.top >= top && box.bottom <= bottom) return;
    center(range);
    hold(row);
    sync();
  }
  function showMatch() {
    if (isDestroyed || !matchBlock?.el.isConnected) return;
    if (performance.now() - lastRevealAt > HOLD_MS) return;
    const match = selectedMatch(matchBlock);
    if (match) {
      if (aimed) {
        aimed = void 0;
        place();
      }
      openRow(match.row);
      pinned = match.row;
      revealed = void 0;
      showRange(match.row, match.range);
      return;
    }
    if (isWebKit || !pinned || revealed && !revealed.row) return;
    const box = pinned.getBoundingClientRect();
    if (!isOutside(box)) return;
    if (options.scrollToRow) options.scrollToRow(indexOf(pinned));
    else center(pinned);
  }
  let restoreCopy;
  function showForCopy(event) {
    const selection = selectionIn(layer.getRootNode());
    if (event.defaultPrevented || !selection) return;
    const all = event.type === "selectstart";
    if (all ? event.target !== doc.body : selection.isCollapsed) return;
    const range = all ? void 0 : selection.getRangeAt(0);
    const clipped = range?.endContainer?.hidden || range?.startContainer?.hidden;
    restoreCopy?.();
    const hidden = Array.from(
      layer.querySelectorAll(":scope>[hidden],:scope>*>[hidden]")
    ).filter(
      (el) => range ? range.intersectsNode(el) || clipped && range.intersectsNode(layer) : el.matches(":first-child,:last-child")
    );
    if (!hidden.length && !range?.intersectsNode(layer)) return;
    for (const el of hidden) setHidden(el, false);
    layer.classList.add("fl-copy");
    if (range && isWebKit && hidden.some(
      (el) => el.contains(selection.anchorNode) || el.contains(selection.focusNode)
    ))
      selection.extend(selection.focusNode, selection.focusOffset);
    restoreCopy = () => {
      restoreCopy = void 0;
      layer.classList.remove("fl-copy");
      for (const el of hidden) setHidden(el, true);
    };
    win.requestAnimationFrame(() => restoreCopy?.());
  }
  function onFindKey(event) {
    const { key, ctrlKey, metaKey, altKey } = event;
    if (key === "F3" || (ctrlKey || metaKey) && !altKey && /^[fg]$/i.test(key))
      for (const block of shown) held.add(block);
  }
  function onSelectionChange() {
    if (!isWebKit) return clearGhostSelection(doc);
    if (revealed) return showMatch();
    const range = selectedRange();
    if (!range || range.collapsed) return;
    const row = rowElementOf(range.startContainer);
    if (!row || rowElementOf(range.endContainer) !== row) return;
    const block = blockOf.get(row.parentElement);
    if (shown.has(block) && !row.hasAttribute("hidden")) return;
    startReveal(block, row);
    openRow(row);
    finishReveal({ block, row });
    showMatch();
  }
  function dropAnchor() {
    if (!aimed) {
      anchor = void 0;
      return;
    }
    land();
    clearTimeout(landTimer);
    landTimer = setTimeout(dropAnchor, LAND_MS);
  }
  function measure() {
    place();
    holdAnchor();
    sync();
    reportKeptRows();
  }
  function reportKeptRows() {
    const kept = /* @__PURE__ */ new Set([pinned]);
    for (const index of selectedRows() ?? []) kept.add(rowElement(index));
    for (const row of kept)
      if (row && !row.hasAttribute("hidden")) reportSizes(indexOf(row), [row]);
  }
  function scheduleSettle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
  }
  function settle() {
    if (isDestroyed || !count) return;
    if (performance.now() - lastRevealAt < HOLD_MS) return scheduleSettle();
    anchor = void 0;
    land();
    if (revealed) {
      revealed = void 0;
      sync();
      return;
    }
    const view = viewport();
    const height = rowStart(count - 1) + rowSize(count - 1);
    if (!hasWarnedTall && height * win.devicePixelRatio > 2 ** 24) {
      hasWarnedTall = true;
      console.warn(
        `find-layer: at ${Math.round(height)}px, native Find may scroll to the wrong row or miss matches. Paginate or load fewer rows.`
      );
    }
    const to = rowAt(view.top + view.height - 1);
    for (let i = rowAt(view.top); i <= to; i++) {
      const row = rowElement(i);
      measured.add(row);
      if (!warn) continue;
      const own = ownHeight(row);
      if (Math.abs(own - rowSize(i)) <= 1) continue;
      warn(i, rowSize(i), own);
      warn = void 0;
    }
  }
  function canSplit(block) {
    return !shown.has(block) && !held.has(block) && !block.el.matches(":target");
  }
  function splitBlock(block) {
    oversized.delete(block);
    const at = blocks.indexOf(block);
    if (at < 0) return;
    blocks.splice(at, 1);
    addBlocks(block.first, block.first + block.count, at);
    block.el.remove();
  }
  function shiftBlocks(from, delta) {
    for (let k = from; k < blocks.length; k++) blocks[k].first += delta;
  }
  function growBlock(k, index, n) {
    const block = blocks[k];
    const before = block.el.children[index - block.first] ?? null;
    block.el.insertBefore(makeRows(index, index + n), before);
    block.count += n;
    if (block.count > BLOCK_SIZE * 2) oversized.add(block);
    shiftBlocks(k + 1, n);
  }
  function insert(index, n = 1) {
    if (n <= 0) return;
    index = Math.max(0, Math.min(index, count));
    count += n;
    const k = blocks.length ? blockIndexAt(index) : 0;
    const block = blocks[k];
    if (!block) addBlocks(0, n, 0);
    else if (index === count - n) {
      const grown = Math.min(n, Math.max(0, BLOCK_SIZE - block.count));
      if (grown) growBlock(k, index, grown);
      addBlocks(index + grown, count, k + 1);
    } else if (index > block.first || block.count + n <= BLOCK_SIZE)
      growBlock(k, index, n);
    else {
      const added = addBlocks(index, index + n, k);
      shiftBlocks(k + added, n);
    }
    measure();
  }
  function remove(index, n = 1) {
    index = Math.max(0, index);
    n = Math.min(n, count - index);
    if (n <= 0) return;
    const from = blockIndexAt(index);
    let left = n;
    let k = from;
    while (left > 0) {
      const block = blocks[k];
      const at = Math.max(0, index - block.first);
      const size = Math.min(block.count - at, left);
      for (let j = 0; j < size; j++) {
        const row = block.el.children[at];
        if (pinned === row) pinned = void 0;
        if (revealed?.row === row) revealed = void 0;
        if (anchor?.row === row) anchor = void 0;
        row.remove();
      }
      block.count -= size;
      left -= size;
      if (block.count) {
        if (at === 0) block.first = index;
        k++;
        continue;
      }
      block.el.remove();
      blocks.splice(k, 1);
      shown.delete(block);
      oversized.delete(block);
      if (revealed?.block === block) revealed = void 0;
      if (matchBlock === block) matchBlock = void 0;
      if (aimed === block) aimed = void 0;
    }
    shiftBlocks(k, -n);
    count -= n;
    measure();
  }
  function update(index) {
    if (index < 0 || index >= count) return;
    const row = rowElement(index);
    measured.delete(row);
    nameRow(row, index);
    const content = contentOf(index);
    const isInUse = typeof content !== "string" && hasRendered(content);
    const node = typeof content === "string" ? doc.createTextNode(content) : isInUse ? content : doc.importNode(content, true);
    editChildren(row, node.nodeType === 11 ? node.childNodes : [node], isInUse);
  }
  function positionAt(row, offset) {
    const walker = doc.createTreeWalker(row, win.NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    for (; ; ) {
      if (offset <= node.length) return [node, offset];
      const next = walker.nextNode();
      if (!next) return [node, node.length];
      offset -= node.length;
      node = next;
    }
  }
  function selectRange(range) {
    const selection = doc.getSelection();
    const { startContainer, startOffset, endContainer, endOffset } = range;
    selection?.setBaseAndExtent(
      startContainer,
      startOffset,
      endContainer,
      endOffset
    );
  }
  function select(index, cell, start, end) {
    if (index < 0 || index >= count) return void 0;
    const text = getText(index);
    if (Array.isArray(text))
      for (const { length } of text.slice(0, cell)) {
        start += length + 1;
        end += length + 1;
      }
    const row = rowElement(index);
    pinned = row;
    revealed = void 0;
    openRow(row);
    if (!row.textContent) return void 0;
    const range = doc.createRange();
    range.setEnd(...positionAt(row, end));
    const [node, offset] = positionAt(row, start + 1);
    range.setStart(node, Math.max(0, offset - 1));
    selectRange(range);
    if (!isOutside(row.getBoundingClientRect())) {
      lastRevealAt = performance.now();
      showRange(row, range);
    }
    return range;
  }
  function focusRow(index) {
    if (index < 0 || index >= count) return;
    const row = rowElement(index);
    const { el } = blockOf.get(row.parentElement);
    const selected = selectedRange();
    const range = selected && el.contains(selected.startContainer) ? copyRange(selected) : void 0;
    pinned = row;
    openRow(row);
    if (options.ariaHidden && isBlinkFind(win)) return;
    if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
    el.focus({ preventScroll: true });
    if (!range) return;
    if (isWebKit) range.collapse(true);
    selectRange(range);
  }
  const observer = typeof ResizeObserver === "undefined" ? void 0 : new ResizeObserver(() => {
    if (layer.clientWidth !== width) {
      width = layer.clientWidth;
      measured = /* @__PURE__ */ new WeakSet();
    }
    sync();
  });
  const scrollTarget = isWindow ? win : scrollElement;
  function toggleListeners(method) {
    scrollTarget[method]("scroll", onNativeScroll, true);
    scrollTarget[method]("scroll", sync);
    for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
      scrollTarget[method](type, dropAnchor, { passive: true });
    win[method]("resize", sync);
    layer[method]("beforematch", onBeforeMatch);
    doc[method]("keydown", onFindKey, true);
    if (isWebKit) doc[method]("selectstart", showForCopy);
    doc[method]("copy", showForCopy);
    doc[method]("selectionchange", onSelectionChange);
  }
  build();
  toggleListeners("addEventListener");
  const stopFollowing = followDrag({
    container,
    layer,
    pane: isWindow ? container : scroller,
    viewEdges,
    rowElementOf,
    rowAtY(y) {
      const top = (y - layer.getBoundingClientRect().top) / scaleOf(layer);
      return count ? rowElement(rowAt(top)) : void 0;
    }
  });
  observer?.observe(layer);
  if (!isWindow) {
    const observe = () => {
      if (!isDestroyed) observer?.observe(scroller);
    };
    if (isWebKit) win.requestAnimationFrame(observe);
    else observe();
  }
  sync();
  return {
    element: layer,
    reachesHiddenRows: reaches,
    get count() {
      return count;
    },
    sync,
    measure,
    update,
    insert,
    remove,
    setCount(next) {
      insert(count, next - count);
      remove(next, count - next);
    },
    reset(next = count) {
      count = next;
      build();
      sync();
    },
    rowOf,
    rowOfSelection() {
      return rowOf(selectedRange()?.startContainer ?? doc);
    },
    select,
    focusRow,
    setColumns() {
    },
    stats() {
      return {
        groups: blocks.length,
        shownGroups: shown.size,
        splitRows: 0,
        nodes: blocks.length + count
      };
    },
    destroy() {
      isDestroyed = true;
      clearTimeout(settleTimer);
      clearTimeout(landTimer);
      toggleListeners("removeEventListener");
      stopFollowing();
      observer?.disconnect();
      layer.remove();
    }
  };
}
export {
  wrapCss,
  wrapText
};
