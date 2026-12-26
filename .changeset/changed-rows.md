---
"find-layer": minor
---

Find follows a list as it's filtered, sorted, edited or cut short. The React, Vue, Svelte, Solid and Angular bindings compare the rows in view with yours after each render and bring the layer up to date, so you no longer have to call `reset`, `insert` or `remove` yourself. When only some rows come or go, the rest keep Find's match, so a log that drops old lines or a chat that loads older messages doesn't lose it. A sort or a large filter rebuilds the text. Still call `update(i)` when you edit a row out of view, or a message whose `getText` returns a node while `getRowId` is set.
