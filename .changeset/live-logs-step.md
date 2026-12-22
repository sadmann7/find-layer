---
"find-layer": patch
---

Keep app search in step with a live log. `next()` at the last match went back to the top while rows kept arriving, because every `invalidate()` put the recount off again. The count now refreshes at least once per `recountDelay`, one count at a time, and a step that would wrap counts again first. During a recount, `state.count`, `index` and `match` keep their last values and `stale` stays `true`, instead of dropping to zero and coming back.
