---
"find-layer": patch
---

Scroll to matches in Safari when a list or grid turns text selection off, as AG Grid does. Safari’s Find doesn’t scroll to text it can’t select, so the layer’s text is now selectable there whatever it inherits. In those lists, Select All and a drag across the whole list now also copy the rows near the view, or every row with `mouseSelection` or `appText()`. Lists that use `wrapText` copy every row, and a drag inside them still selects nothing.
