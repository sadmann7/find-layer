---
"find-layer": patch
---

Find reaches rows out of view on sites whose CSS has `[hidden] { display: none }`, a common reset. Before, chats, lists with one row per group and lists with different row heights could only find the rows in view. In development, a warning now says when a style still hides those rows from Find.
