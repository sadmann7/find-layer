---
"find-layer": patch
---

With `wrapText`, Find keeps finding the text of a message whose `getText` returns a custom element that writes its own text. Before, `layer.update(i)` emptied such a message, and so could the framework hooks when nothing had changed.
