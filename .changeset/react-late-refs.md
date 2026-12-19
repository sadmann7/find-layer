---
"find-layer": patch
---

Stop React text layers from rerendering every frame while waiting for a list. Back off checks for late refs and attach as soon as the owner rerenders with the ref ready.
