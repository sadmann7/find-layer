---
"find-layer": patch
---

With `wrapText`, Find keeps the text of a message whose `getText` returns a custom element that writes its own text. Before, `layer.update(i)` emptied it, and the framework hooks could empty it on a render that changed nothing. The hooks also see an edit that only changes the attributes of a message without text of its own.
