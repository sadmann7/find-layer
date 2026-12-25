---
"find-layer": patch
---

Scroll to matches in Safari when a list or grid turns text selection off, as AG Grid does. Safari’s Find doesn’t scroll to text it can’t select, so the layer’s text is now selectable there whatever it inherits. Select All and a drag that starts outside the list now pick up the rows’ text in Safari, as they do in lists that leave selection on. Lists that use `wrapText` are unchanged.
