---
"find-layer": patch
---

Keep the word Find jumped to in place while images above it load. In a `wrapText` chat, an image without a `width` and `height` that took more than a second to load pushed the word down, often out of view. It now stays put for up to 30 seconds while images are loading, and moves freely again as soon as someone scrolls, touches or presses a key in the chat. Setting image sizes is still best, since nothing moves at all.
