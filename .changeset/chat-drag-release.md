---
"find-layer": patch
---

Copy only the messages up to the edge of the chat when a drag is released outside it while it's still scrolling. If the release came just before the newly reached messages were drawn, the selection could run on past the end of the chat and copy every later message.
