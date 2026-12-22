---
"find-layer": patch
---

Stop Find in Firefox from matching across two cells or two rows when the query has a space, as in "Smith Open". Each cell now ends in an invisible `\f` there. Copied rows don't have it, but text from `getSelection().toString()`, the layer's `textContent`, a drag to another app or a middle-click paste on Linux does. Rows laid out with `wrapText`, Firefox Nightly and Firefox before 139 keep the old behavior.
