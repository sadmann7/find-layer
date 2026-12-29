---
"find-layer": patch
---

Jump around a list with measured rows faster. Each time the list measured new rows, the layer resized the text of every row that had been in view. It now resizes only the text near the view, and the rest when it comes back into view, so a jump in an 8-column grid takes about a quarter less work.
