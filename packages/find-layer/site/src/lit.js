import { LitVirtualizer } from "@lit-labs/virtualizer"
import { grid } from "@lit-labs/virtualizer/layouts/grid.js"
import { html } from "lit"
import { createLitTextLayer } from "../../src/adapters/lit-virtualizer"
import { dot, layerOptions } from "./shared"

function items(count) {
  return Array.from({ length: count }, (_, i) => i)
}

export function mountList(_kind, host, options) {
  const track = document.createElement("div")
  track.id = "track"
  const list = new LitVirtualizer()
  // Flow can correct the scroll back to its first row after a text fragment lands.
  list.layout = grid({
    itemSize: { width: host.clientWidth + "px", height: options.ROW + "px" },
    gap: "0",
    flex: { preserve: "height" },
  })
  function setItems(count) {
    track.style.height = count * options.ROW + "px"
    list.items = items(count)
  }
  setItems(options.count)
  list.renderItem = (i) => html`
    <div
      data-row=${i}
      class=${i % 2 ? "dv odd" : "dv"}
      style="--dot:${dot(i)}"
    ></div>
  `
  track.append(list)
  host.append(track)
  const adapter = createLitTextLayer(list, {
    ...layerOptions(options, track),
    scrollElement: host,
  })
  return {
    layer: adapter.layer,
    scroller: host,
    setCount(count) {
      setItems(count)
      list.updateComplete.then(adapter.refresh)
    },
    destroy() {
      adapter.destroy()
      track.remove()
    },
  }
}
