---
"find-layer": patch
---

Screen readers hear every message a wrapped TanStack Virtual chat draws, and only those. In Chromium, an `ariaHidden` layer stays hidden from them after app search continues in the browser’s Find.

If you copied the plain list example, remove `ariaHidden: true`, the row labels and only the `[role="listitem"]` selector from the shared CSS rule. Leave the text layer exposed so NVDA can read the names in Chrome.

For grids, keep `ariaHidden: true` and the cell labels. Replace the old `::before` rule with the [grid CSS](https://find-layer.vercel.app/docs/react#label-rows-and-cells) so NVDA reads the values in Chrome and Firefox counts each match once.
