---
"find-layer": patch
---

In Chrome on Android, a long press in an unwrapped list selects the word again, with handles and **Copy**. Before, adding find-layer made it select nothing. Pass `selectable: false` to keep it off.
