---
"find-layer": patch
---

Find the right row when many rows share the same text. In a list of repeated statuses, log lines or messages, adding or removing a row could make Find miss a new match or stop at one that was gone. After a change, the React, Vue, Svelte, Solid and Angular bindings now compare every row in the background, in short steps, and fix the ones that differ. When a comparison finds nothing to fix, the next one waits longer the longer it took, so a long list that changes all the time doesn't keep the page busy. In React this also catches rows whose text you edit or reorder out of view, within several seconds in a very long list that keeps changing. Call `update(i)` or `reset()` to update Find right away. A message still needs `update(i)` if only its formatting changed, or if its `getText` returns a node while `getRowId` is set. `getText` runs more often than before, so keep it free of side effects.
