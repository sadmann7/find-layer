---
"find-layer": patch
---

Copy the right messages from a chat when a drag starts or ends on an author name or in the empty space around a bubble. It used to select other messages, or only the names. A drag released outside the chat now stops at the last message in view, instead of also selecting every message above or below it. Names are left out of a selection that crosses messages. Copied messages are now always on separate lines in Chromium.
