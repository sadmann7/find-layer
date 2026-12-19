---
"find-layer": minor
---

Mount a text layer in a shadow root without adding the base CSS by hand. Pass the root to `onFindHint` to hear local reveals.

Use `createLitTextLayer` from `find-layer/lit-virtualizer` with a `<lit-virtualizer>` element. The adapter reads the item count and uses Lit’s scroll method. `@lit-labs/virtualizer` is an optional peer.
