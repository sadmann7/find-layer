---
"find-layer": patch
---

Download images in a chat only as they come near the view. With `wrapText`, every image, iframe and video in every message started to download as soon as the chat opened. The layer's copies now always use `loading="lazy"`, also when your own markup says `eager`; your markup isn't changed. Firefox still downloads video and audio at once, since it can't load them lazily. Give images a `width` and `height`, because one that loads after Find has jumped can still push the match down.
