import type { LitVirtualizer } from "@lit-labs/virtualizer"
import { createLitTextLayer } from "find-layer/lit-virtualizer"
import { onFindHint } from "find-layer/search"

export function connectList(root: ShadowRoot, list: LitVirtualizer<string>) {
  const viewport = list.parentElement!
  const adapter = createLitTextLayer(list, {
    container: viewport,
    scrollElement: viewport,
    rowHeight: 32,
    getText: (i) => list.items[i],
  })
  const stop = onFindHint(root, () => adapter.layer.sync())
  adapter.refresh()
  return () => {
    stop()
    adapter.destroy()
  }
}
