---
"find-layer": patch
---

Reduce pauses in Safari when removing thousands of groups, resetting a list or calling `destroy()` before removing its container. In Safari 26.4 and later, fixed-height lists that stay at standard zoom with whole-pixel rows and integer pixel density close faster even when the container goes first, but custom group margins can shift Find highlights.
