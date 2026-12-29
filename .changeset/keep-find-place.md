---
"find-layer": patch
---

Keep Find's place when a list is filtered or a column is hidden, moved or added. Pressing Enter used to go back to the first match, because `reset()` replaced every row. It now keeps the rows in view, so Find carries on from there, also in `wrapText` chats and with every framework hook. Text you selected stays selected if its row does. If you change the rows yourself, call `reset(count)` as before.
