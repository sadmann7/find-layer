---
"find-layer": patch
---

The React, Vue, Svelte, Solid and Angular bindings call `getText` less often when rows change. Editing one row used to read each row in view five times, and now reads it three times. Changing several rows in view at once used to read every row of the list about twice at 1,000 rows, and now reads it about once.
