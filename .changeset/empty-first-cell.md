---
"find-layer": patch
---

Keep a row in its columns when its first cell starts empty and `update()` fills it later. In the first row of each block, such as rows 0, 100 and 200, the text landed in the second column and pushed the rest of the row aside.
