---
"find-layer": patch
---

Sort a chat faster. With `wrap: wrapText` and a framework hook following the rows, sorting 2,000 messages took about 175 ms in Chrome and 245 ms in Firefox, because the layer measured itself after every message that moved. It now measures once, and the same sort takes about 25 and 40 ms.
