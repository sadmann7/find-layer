---
"find-layer": minor
---

Make chats download less than half as much. Import a hook or adapter from `find-layer/wrap/react` instead of `find-layer/react`, and leave out the `wrap` option. A React chat built with Vite then adds 12.4 kB gzipped instead of 28.0 kB. The hooks have the same names and options, and `wrap: wrapText` keeps working as before. Every framework and adapter has such a path, such as `find-layer/wrap/vue` and `find-layer/wrap/virtua`. Keep using `wrap` on a page that also has a list without wrapping, since the two share more code that way.
