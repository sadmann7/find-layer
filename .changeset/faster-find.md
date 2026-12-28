---
"find-layer": minor
---

Find shows the first match about twice as fast in a long list in Chrome and Edge 145 or later, and uses about half the memory with 100,000 rows. Before, only lists with `ariaHidden` or `appText()` and one row height got this. Now most lists do, also with rows of different heights. Building the layer takes a little longer. Without `ariaHidden` or `appText()`, rows that have been in view leave the faster format. A pasted query with a tab in it no longer matches text in two cells of a hidden row, and `textContent` can include the layer's own control characters. Copied text doesn't. Lists with `appText()` and rows of different heights, wrapped text, `split: "all"` and `groupSize: 1` work as before.
