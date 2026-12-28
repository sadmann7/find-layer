---
"find-layer": patch
---

A list or table stays on the page when one edit adds many rows and removes others. The layer could ask `getText` for a row that was gone, and the error made React remove the list. An app that calls `layer.insert` and then `layer.remove` itself could also be left with the wrong text in some rows.
