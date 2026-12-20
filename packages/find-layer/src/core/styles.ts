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
}
