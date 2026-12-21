---
"find-layer": patch
---

Reduce pauses in Safari when removing thousands of groups, resetting a list or calling `destroy()` before removing its container. If a framework removes the container first, the speedup also applies to lists with fixed whole-pixel row heights that stay at standard zoom and integer pixel density.
