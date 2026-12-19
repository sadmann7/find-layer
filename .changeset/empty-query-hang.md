---
"find-layer": patch
---

App search no longer hangs on an empty query, a layer that starts empty reads each row once when rows arrive, and a `groupSize` below 1 is treated as 1 instead of stalling the build.
