---
"find-layer": patch
---

Keep the word Find jumped to in place while images load above it. In a `wrapText` chat, an image without a `width` and `height` that took more than a second to load pushed the word down, often out of view. The word now stays put for up to 30 seconds while images load, and is let go as soon as someone scrolls or presses a key in the chat, or clicks or taps anywhere on the page. On iPhone, a late image can still move the word. Set image sizes where you can, so nothing has to move.
