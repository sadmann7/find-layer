---
"find-layer": patch
---

Find the first match in long lists faster in Chromium, with less memory, and keep scrolling and selecting text smooth while a search has many matches. This applies to lists with rows of one height and `ariaHidden: true`. Lists that are right-to-left or have `visibleText`, letter-spacing or more than 30 columns work as before. In the faster lists, a query with a pasted tab no longer matches text in two cells. While Find holds thousands of matches, copied text is exact, but code that reads `getSelection().toString()` gets control characters between cells and rows.
