---
"find-layer": patch
---

The last app search you stepped through hands its match to the browser, even while it scrolls. Destroying that search hands control back to the previous one. The handoff skips Cmd+F and Ctrl+F when a handler calls `preventDefault()` or `stopPropagation()`.
