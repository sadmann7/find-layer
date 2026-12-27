---
"find-layer": patch
---

Keep chat text the right size when an iPhone turns to landscape. On a page that doesn't set `text-size-adjust`, Safari enlarged the text of a `wrapText` chat, so it spilled out of its bubble and covered the next message. A value your page sets is still followed, and iPad is unchanged.
