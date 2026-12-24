---
"find-layer": patch
---

Make many scattered inserts and removals fast. Edits made in the same task now share one layout update, so cells of rows that come into view are cut in a microtask, or as soon as the layer is read.
