# find-layer

Make **Cmd+F** and **Ctrl+F** work across a virtual list, grid, chat log, or canvas.
Your virtualizer draws the visible rows. find-layer keeps every row’s text in
searchable `hidden="until-found"` blocks, in reading order.

[Try it with 100,000 rows](https://find-layer.vercel.app/) · [Read the docs](https://find-layer.vercel.app/docs)

## Install

Copy this prompt into your agent, or [choose a framework](https://find-layer.vercel.app/docs#install).

```text
Set up find-layer in this plain JavaScript project. No framework is required.

1. Install find-layer with the project's package manager. If a policy blocks it, stop and ask me without changing the policy.
2. Add "Before using find-layer, read node_modules/find-layer/docs/llms.txt" to AGENTS.md and read it now.
3. Make the list searchable. Use find-layer/tanstack-virtual for TanStack Virtual, find-layer/virtua for virtua, find-layer/react-window for react-window 2, or find-layer for a custom list.
4. Open the page. Press Cmd+F or Ctrl+F and search for text unique to a row far offscreen. Check that the browser's Find bar counts it and scrolls to it.
```

Or install it yourself with `npm install find-layer`. The core has no runtime dependencies.

## Quick start

Give the viewport a scrollable track as tall as the full list.

```html
<div id="viewport" style="height: 360px; overflow: auto">
  <div id="track" style="position: relative"></div>
</div>
```

```js
import { createTextLayer } from "find-layer"

const rows = Array.from({ length: 100_000 }, (_, i) => `Invoice ${i + 1}`)
const track = document.querySelector("#track")
const rowHeight = 32
track.style.height = `${rows.length * rowHeight}px`

const layer = createTextLayer({
  container: track,
  scrollElement: document.querySelector("#viewport"),
  count: rows.length,
  rowHeight,
  getText: (i) => rows[i],
})
```

Open Find and search for `Invoice 82543`. The browser scrolls to the matching row.
Let the layer draw each value once so Find counts it once. Keep backgrounds,
buttons, and accessible labels in your virtualizer. Call `layer.destroy()` on unmount.

## Browser support

| Engine | Find reaches offscreen rows in | Limit |
| --- | --- | --- |
| Chromium | Chrome and Edge 102+ | The first search can be slow on large lists. Counts can stay stale after edits. |
| Gecko | Firefox 139+ | The counter stops at 1,000. Frequent words can slow scrolling. |
| WebKit | Safari 26.2+ on Mac | The counter stops at 1,000 and the match number can be off. Last checked on Safari 27.0.1 with find-layer 0.1.0. |

Older browsers can search visible rows. Use [app search](https://find-layer.vercel.app/docs/app-search) for an exact count or a fallback.

## Guides

- [Core API](https://find-layer.vercel.app/docs/core) and [browser support](https://find-layer.vercel.app/docs/browser-support)
- Adapters for [TanStack Virtual](https://find-layer.vercel.app/docs/tanstack-virtual), [virtua](https://find-layer.vercel.app/docs/virtua), and [react-window](https://find-layer.vercel.app/docs/react-window)
- [React](https://find-layer.vercel.app/docs/react), [Vue](https://find-layer.vercel.app/docs/vue), [Svelte](https://find-layer.vercel.app/docs/svelte), [Solid](https://find-layer.vercel.app/docs/solid), and [Angular](https://find-layer.vercel.app/docs/angular)
- [Web components, shadow DOM, and Lit](https://find-layer.vercel.app/docs/web-components)

[MIT](LICENSE)
