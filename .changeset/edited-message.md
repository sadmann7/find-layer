---
"find-layer": patch
---

Go to the right match after a chat message changes. With `wrapText`, editing the message that held Find's match could make the next Enter skip it, even though the word was still there. This happened when the new text replaced several blocks, such as a list and a paragraph turned into one paragraph. Enter now finds the word in the edited message first. Joining two paragraphs can still skip it.
