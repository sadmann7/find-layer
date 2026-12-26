declare const process: { env: { NODE_ENV?: string } }

const ORDER_ID = "find-layer-order"

// An !important rule in the first cascade layer beats any CSS reset for [hidden].
export const hiddenCss =
  "@layer find-layer{.fl-layer [hidden=until-found]{display:block!important}}"

function warnHidden(hidden: Element) {
  if (getComputedStyle(hidden).display !== "none") return
  console.warn(
    'find-layer: a style gives hidden rows display: none, so Find can only reach the rows in view. Leave them out of it with [hidden]:not([hidden="until-found"]).',
  )
}

export let warnHiddenInDev: typeof warnHidden | undefined
try {
  if (process.env.NODE_ENV !== "production") warnHiddenInDev = warnHidden
} catch {
  // Bundlers replace the expression. Without one, process doesn't exist.
}

const sheets = new WeakMap<Document, Map<string, CSSStyleSheet>>()

/** Adds a style sheet once to the document or shadow root that holds `container`. */
export function injectStyles(container: HTMLElement, id: string, css: string) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  const root = container.getRootNode()
  const shadow =
    win?.ShadowRoot && root instanceof win.ShadowRoot ? root : undefined
  if ((shadow ?? doc).getElementById(id)) return
  if (
    shadow &&
    win &&
    "adoptedStyleSheets" in shadow &&
    typeof win.CSSStyleSheet?.prototype.replaceSync === "function"
  ) {
    try {
      // A constructed sheet can only be adopted in its own document.
      let own = sheets.get(doc)
      if (!own) sheets.set(doc, (own = new Map()))
      let sheet = own.get(id)
      if (!sheet) {
        sheet = new win.CSSStyleSheet()
        sheet.replaceSync(css)
        own.set(id, sheet)
      }
      if (!shadow.adoptedStyleSheets.includes(sheet)) {
        shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet]
      }
      return
    } catch {
      // Some implementations expose the API but reject adoption.
    }
  }
  const style = doc.createElement("style")
  style.id = id
  style.textContent = css
  const parent = shadow ?? doc.head
  parent.append(style)
  declareLayerFirst(shadow ?? doc, parent)
}

function declareLayerFirst(root: Document | ShadowRoot, parent: ParentNode) {
  if (root.getElementById(ORDER_ID)) return
  const order = (root.ownerDocument ?? (root as Document)).createElement(
    "style",
  )
  order.id = ORDER_ID
  order.textContent = "@layer find-layer;"
  parent.prepend(order)
}

const protectedLayers = new WeakMap<ShadowRoot, Set<HTMLElement>>()

// An adopted sheet's layers come after every style element's, and a strict CSP
// logs an error for each style element.
export function protectHidden(layer: HTMLElement): (() => void) | undefined {
  const root = layer.getRootNode() as ShadowRoot
  if (root.nodeType !== 11) return
  const probe = layer.ownerDocument.createElement("div")
  probe.setAttribute("hidden", "until-found")
  layer.append(probe)
  if (getComputedStyle(probe).display === "none") declareLayerFirst(root, root)
  probe.remove()
  const layers = protectedLayers.get(root) ?? new Set()
  protectedLayers.set(root, layers.add(layer))
  return () => {
    layers.delete(layer)
    if (!layers.size) root.getElementById(ORDER_ID)?.remove()
  }
}
