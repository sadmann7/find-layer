---
"find-layer": patch
---

Stop Find in Firefox from matching across two cells or two rows when the query has a space, as in "Smith Open". Rows laid out with `wrapText` keep the old behavior. If your code reads `getSelection().toString()` or the layer’s `textContent` in Firefox, remove the `\x1f` that now ends each cell. Copied rows don’t have it.
