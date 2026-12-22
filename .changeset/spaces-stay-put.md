---
"find-layer": patch
---

Stop Find in Firefox from matching across two cells or two rows when the query has a space, as in "Smith Open". Each cell now ends in an invisible `\f` there. Copied rows don't have it, unless Find is open with tens of thousands of matches and the copy is large. Text from `getSelection().toString()`, the layer's `textContent`, a drag to another app or a middle-click paste on Linux has it too. Rows laid out with `wrapText`, Firefox Nightly and Firefox before 139 keep the old behavior. Building a list of 100,000 rows in Firefox takes about 15% longer.
