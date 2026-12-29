---
"find-layer": patch
---

Scroll lists and grids more smoothly in Chromium on slow computers. Scrolling a row into view made the browser lay out its whole block of rows again, one row at a time. The layer now prepares several rows at once, so an 8-column grid on a CPU slowed four times drops far fewer frames. Grids with 20 columns or more gain little.
