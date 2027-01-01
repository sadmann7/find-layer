---
"find-layer": patch
---

With `wrapText`, Find keeps the text of a message whose `getText` returns a custom element that writes its own text. Before, `layer.update(i)` emptied it, and the framework hooks could empty it on a render that changed nothing. Without `getRowId`, the hooks also see an edit to the attributes of an empty custom element when the message has no other text.
