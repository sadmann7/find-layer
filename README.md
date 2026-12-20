# find-layer

Make **Cmd+F** and **Ctrl+F** find rows your virtual list hasn’t rendered yet.
Your virtualizer draws the visible rows. A searchable text layer covers the full list.

[Try 100,000 rows](https://find-layer.vercel.app/) · [Docs](https://find-layer.vercel.app/docs) · [Browser support](https://find-layer.vercel.app/docs/browser-support)

## Install

```sh
npm install find-layer
```

The core has no runtime dependencies. [Choose an adapter or framework](https://find-layer.vercel.app/docs#install).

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

```html
<div id="viewport" style="height: 360px; overflow: auto">
  <div id="track" style="position: relative"></div>
</div>
```

```js
import { createTextLayer } from "find-layer"

const track = document.querySelector("#track")
const count = 100_000
const rowHeight = 32
track.style.height = `${count * rowHeight}px`

const layer = createTextLayer({
  container: track,
  scrollElement: document.querySelector("#viewport"),
  count,
  rowHeight,
  getText: (i) => `Invoice ${i + 1}`,
})
```

Search for `Invoice 48210` to jump to that row. Let the layer draw the text once
so Find counts each match once. Call `layer.destroy()` on unmount.

## License

[MIT](LICENSE)
