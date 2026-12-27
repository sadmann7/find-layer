---
"find-layer": patch
---

Copy rows as plain text. When a selection stays inside the list and covers more than one cell, the clipboard gets text with a tab between cells and a line break between rows, and no longer HTML. The HTML had no rows or cells, so a paste could put everything in one spreadsheet cell. Chats that use `wrap` still copy their formatting. To add your own HTML, handle `copy` and call `preventDefault()`.
