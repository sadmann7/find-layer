---
"find-layer": patch
---

Find shows the first match about twice as fast with 100,000 rows in Chrome and Edge 145 or later, and uses about half the memory. This applies to lists with one `rowHeight` and at least 100,000 cells, such as 34,000 rows with three searchable columns. Before, only lists with `ariaHidden` or `appText()` got this, and they still do at any length. Shorter lists, and lists with rows of different heights, work as before. In the longer lists, building the layer takes a little longer, and rows that have been in view leave the faster format. A pasted query with a tab in it doesn't match text in two cells of a hidden row there, and `textContent` can include the layer's own control characters. Copied text doesn't.
