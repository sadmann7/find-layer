---
"find-layer": minor
---

Let people select and copy text in lists that use `appText()`, with nothing to turn on. Dragging, double-clicking a word, triple-clicking a row and Shift-clicking work, and Ctrl+A or Cmd+A copies every row. Pass `selectable: false` to keep it off. Lists where the layer draws the text still need `selectable: mouseSelection`, and warn in development when a drag selects nothing. Lists with `user-select: none` are left alone, also with `mouseSelection`, and so are presses where your code calls `preventDefault()` on `mousedown`. Lists that people drag rows in with pointer events should do one of the two.
