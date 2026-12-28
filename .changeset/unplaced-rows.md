---
"find-layer": patch
---

Keep a list's text on screen when a row arrives before the list knows its position. When `getRowStart` returned `0` for a new row, the text of every row disappeared until the list was next measured. The layer now places such a row below the ones before it, and uses `rowHeight` when `getRowSize` returns nothing.
