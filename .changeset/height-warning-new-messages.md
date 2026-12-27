---
"find-layer": patch
---

Stop the development warning about row heights from appearing for new and streaming messages in a `wrapText` chat. The layer now waits until the list has placed a new message, and until a message has stopped changing for half a second, before it compares their heights.
