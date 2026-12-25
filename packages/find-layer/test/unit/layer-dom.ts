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
    // Chromium's grid blocks have separators of their own.
    window.textOf = (root) =>
      textNodesOf(root)
        .map((node) => {
          const text = node.data
            // oxlint-disable-next-line no-control-regex
            .replace(/[\u{85}\n]\u{80}[\u{80}-\u{9f}]*\u{1f}/gu, "\n")
            // oxlint-disable-next-line no-control-regex
            .replace(/\u{85}[\u{80}-\u{9f}]+\u{1f}/gu, "\t")
          return text === node.data || node.previousSibling
            ? text
            : text.slice(1)
        })
        .join("")
  })
}
