// Reads a layer's blocks wherever they sit: in the layer, in a hidden wrapper,
// or in the shadow roots the layer uses in Firefox.
import type { Page } from "playwright"

export async function addLayerReaders(page: Page) {
  await page.addInitScript(() => {
    window.blocksOf = (root) =>
      Array.from(root.children).flatMap((el) => {
        if (el.classList.contains("fl-ruler")) return []
        if (el.shadowRoot) return blocksOf(el.shadowRoot)
        return el.classList.contains("fl-group")
          ? [el as HTMLElement]
          : blocksOf(el)
      })
    window.textNodesOf = (root) =>
      Array.from(root.childNodes).flatMap((node) =>
        node.nodeType === 3
          ? [node as Text]
          : textNodesOf((node as Element).shadowRoot ?? (node as Element)),
      )
    window.textOf = (root) =>
      textNodesOf(root)
        .map((node) => node.data)
        .join("")
  })
}
