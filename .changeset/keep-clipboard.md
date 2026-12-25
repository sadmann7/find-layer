---
"find-layer": patch
---

Keep the clipboard when a drag over a list selects no text. A list whose rows have no text of their own, such as one with `aria-label`s or `appText()`, could still end up selected, and copying then replaced the clipboard with nothing.
