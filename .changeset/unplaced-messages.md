---
"find-layer": patch
---

Keep a chat's text on screen when a message arrives before the list knows its position. In a `wrapText` chat whose `getRowStart` returned `0` or nothing for a new message, as the react-virtuoso example did, the text of every message disappeared until the list next changed height. The layer now places such a message below the ones before it, and uses `rowHeight` when `getRowSize` returns nothing.
