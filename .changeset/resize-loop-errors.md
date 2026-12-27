---
"find-layer": patch
---

Scrolling a chat or a list with measured rows no longer logs "ResizeObserver loop completed with undelivered notifications". The error only added noise to error trackers, in every browser. If you still see it with virtua, or with TanStack Virtual in Vue, Solid or Angular, it comes from the virtualizer.
