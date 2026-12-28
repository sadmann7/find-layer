---
"find-layer": patch
---

Keep a list's text visible when you call `insert()` before the new row count applies and the last row has no position yet. The text of every row disappeared until the count applied. This affected `useTextLayer` and its Vue, Svelte, Solid and Angular versions, in lists whose `getRowStart` returns `0` for a row the list hasn't placed.
