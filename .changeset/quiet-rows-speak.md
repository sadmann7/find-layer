---
"find-layer": patch
---

Screen readers hear every message a wrapped TanStack Virtual chat draws, and only those. In Chromium, an `ariaHidden` layer stays hidden from them after app search continues in the browser’s Find.

If you copied the list or grid example, keep `ariaHidden: true` and the item or cell labels. Replace the old `::before` rule with the [label CSS](https://find-layer.vercel.app/docs/react#label-rows-and-cells) so NVDA reads the values in Chrome. Firefox still counts each match once.
