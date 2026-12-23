---
"find-layer": patch
---

Land on every match when stepping with Find on Page on iPhone in chats that are scaled close to 1, such as `transform: scale(.99)`. Row heights were off by a pixel there, which stopped Find on the way to the match.
