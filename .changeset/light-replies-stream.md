---
"find-layer": patch
---

Keep memory low while a Markdown reply streams. `wrapText` copied the whole message on every `update`, and Firefox could hold about a gigabyte of those copies after a long reply. It now copies only the parts that changed.
