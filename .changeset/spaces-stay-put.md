---
"find-layer": patch
---

Stop Find in Firefox from matching across two cells or two rows when the query has a space, as in "Smith Open". Copied rows still have a tab between cells. If your code reads `getSelection().toString()` or the layer’s `textContent` in Firefox, remove the `\x1f` that now ends each cell.
