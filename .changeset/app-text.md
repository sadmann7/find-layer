---
"find-layer": minor
---

Keep a grid's own look. Pass `visibleText: appText()` from `find-layer/app-text`, and your cells keep drawing their text with its own colors, fonts and alignment. The layer becomes transparent and only carries the browser's highlights, which line up with your text without `columns` or `cellPadding`. Works with every adapter and framework.
