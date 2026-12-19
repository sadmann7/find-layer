import { LitVirtualizer } from "@lit-labs/virtualizer"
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
  function setItems(count) {
    track.style.height = count * options.ROW + "px"
    list.items = items(count)
  }
  setItems(options.count)
  list.renderItem = (i) => html`
    <div
      class=${i % 2 ? "dv odd" : "dv"}
      style="width:100%;height:${options.ROW}px;--dot:${dot(i)}"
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
