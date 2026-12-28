---
"find-layer": patch
---

A `wrapText` chat keeps up with its messages after two rare edits. Adding many messages while dropping others could throw, which made React remove the chat. An edit that brought another edited message into view could make the layer stop following the messages, so old text stayed over the wrong ones and Find missed the new text.
