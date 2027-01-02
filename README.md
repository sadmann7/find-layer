# find-layer

Make **Cmd+F** find rows your virtual list hasn’t rendered yet.
Your virtualizer draws the visible rows. A searchable text layer covers the full list.

[Try a 4,000-message chat](https://find-layer.vercel.app/) · [Docs](https://find-layer.vercel.app/docs) · [Browser support](https://find-layer.vercel.app/docs/browser-support)

## Before you start

**Who draws the text.** By default the layer draws the visible text, so your
rows have to stop drawing it, or Find counts visible matches twice. Your rows keep
their [backgrounds, borders and controls](https://find-layer.vercel.app/docs#draw-each-value-once).
This suits new lists and plain text. If your one-line cells already have their own
colors, fonts or alignment, pass `visibleText: appText()` from `find-layer/app-text`
and [they keep drawing their text](https://find-layer.vercel.app/docs/app-text).

**How large a list can be.** The first search in Chromium
[takes longer as a list grows](https://find-layer.vercel.app/docs/performance#build-and-find-times).
Browsers also [limit a list’s height](https://find-layer.vercel.app/docs/performance#check-the-scroll-height),
with or without find-layer. At 100% zoom, Chromium can scroll to matches in about
262,000 rows of 32 px on a 2x display, or 524,000 on a 1x display.

## Install

```sh
npm install find-layer
```

The core is about 20 KB gzipped and has no runtime dependencies. [Choose an adapter or framework](https://find-layer.vercel.app/docs#install).

<details>
<summary>Install with an agent</summary>

Copy this prompt for plain JavaScript.

```text
Set up find-layer in this plain JavaScript project. No framework is required.

1. Install find-layer with the project's package manager. If a policy blocks it, stop and ask me without changing the policy.
2. Add "Before using find-layer, read node_modules/find-layer/docs/llms.txt" to AGENTS.md and read it now.
3. Make the list searchable. Use find-layer/tanstack-virtual for TanStack Virtual, find-layer/virtua for virtua, find-layer/react-window for react-window 2, or find-layer for a custom list.
4. Open the page. Press Cmd+F or Ctrl+F and search for text unique to a row far offscreen. Check that the browser's Find bar counts it and scrolls to it.
```

</details>

## Quick start

Give the list a scrolling viewport and a track as tall as all its rows.

```js
import { createTextLayer } from "find-layer"

const count = 100_000
const rowHeight = 32

const viewport = document.createElement("div")
viewport.style.cssText = "height: 360px; overflow: auto"
const track = document.createElement("div")
track.style.position = "relative"
track.style.height = `${count * rowHeight}px`
viewport.append(track)
document.body.append(viewport)

export const layer = createTextLayer({
  container: track,
  scrollElement: viewport,
  count,
  rowHeight,
  getText: (i) => `Invoice ${i + 1}`,
})
```

Search for `Invoice 48210` to jump to that row. The layer draws the text,
so the track needs no rows of its own. Call `layer.destroy()` on unmount.

## License

[MIT](LICENSE)
