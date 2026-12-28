---
"find-layer": patch
---

Keep a TanStack Virtual list in React correct when it resizes while React is still preparing a render that adds or removes rows. The layer used the new row count before the app had the rows, so the page logged a `getText` error, and a list with wrapped text could keep the wrong rows. The layer now waits until React has committed the new count.
