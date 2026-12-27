---
"find-layer": patch
---

Find the right row when many rows share the same text. In a list of repeated statuses, log lines or messages, adding or removing a row could make Find miss a new match or stop at one that was gone. After a change, the React, Vue, Svelte, Solid and Angular bindings now compare every row in the background and fix the ones that differ, in short steps that keep the page responsive. In React this also catches rows whose text you edit or reorder out of view, usually within a second or two. Call `update(i)` or `reset()` to update Find right away. `getText` runs more often than before, so keep it free of side effects.
