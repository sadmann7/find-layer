---
"find-layer": patch
---

Keep text on its rows in TanStack Virtual lists when measured heights change but the total height doesn't. The React, Vue, Svelte, Solid and Angular bindings do this whenever they update; with the plain adapter, call `refresh()`.
