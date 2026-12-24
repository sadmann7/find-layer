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

// src/core/support.ts
function supportsUntilFound() {
  return typeof HTMLElement !== "undefined" && "onbeforematch" in HTMLElement.prototype;
}
function isBlinkFind(win) {
  return supportsUntilFound() && win.navigator.vendor !== "Apple Computer, Inc." && !!win.CSS?.supports?.("selector(::search-text)");
}

export {
  injectStyles,
  clearGhostSelection,
  supportsUntilFound,
  isBlinkFind
};
