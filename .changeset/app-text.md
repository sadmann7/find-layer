---
"find-layer": minor
---

Keep a grid's own look. Pass `visibleText: appText()` from `find-layer/app-text`, and your cells keep drawing their text with its own colors, fonts and alignment. The layer becomes transparent and only carries the browser's highlights, which line up with your text without `columns` or `cellPadding`. Text that `getText` leaves out, such as row buttons and headings, stays your own, so people can still find and select it. Works with every adapter and framework.
