---
"find-layer": patch
---

Find the first match in long lists faster in Chromium, with less memory, and keep scrolling smooth while a search has many matches. This applies to lists with rows of one height and `ariaHidden: true` or `visibleText: appText()`. Lists that are right-to-left or have letter-spacing, more than 30 columns, or more than 18 with `appText()`, work as before. In the faster lists, a query with a pasted tab no longer matches text in two cells.
