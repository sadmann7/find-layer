---
"find-layer": patch
---

Find shows the first match about twice as fast in long lists with one `rowHeight` in Chrome and Edge 145 or later, and uses about half the memory with 100,000 rows. Before, only lists with `ariaHidden` or `appText()` got this. Building the layer takes a little longer. Without `ariaHidden` or `appText()`, rows that have been in view leave the faster format. A pasted query with a tab in it no longer matches text in two cells of a hidden row, and `textContent` can include the layer's own control characters. Copied text doesn't. Lists with rows of different heights work as before.
