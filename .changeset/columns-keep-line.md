---
"find-layer": patch
---

Keep columns in line when a list's font changes. After a responsive font size, a font class or `measure()`, the text in the second and later columns stayed where the old font put it, so Find's highlight sat beside the word. The layer now measures those columns again as soon as the font changes, with or without a resize.
