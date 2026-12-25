---
"find-layer": patch
---

Show columns past the right edge in react-window. When a `List`'s rows are wider than the list, the layer stopped at the list's width, so text further right was missing and Find counted matches there without showing them. The layer is now as wide as the rows.
