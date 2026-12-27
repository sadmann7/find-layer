---
"find-layer": patch
---

Fix long jumps in wrapped text in Chrome on Android. Find could stop several messages, or hundreds, away from its match in a long chat, because the page scrolls there smoothly while the list measures the messages it passes. The match now ends in view.
