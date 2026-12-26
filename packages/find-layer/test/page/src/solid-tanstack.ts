import type { ListOptions } from "./shared.ts"
import { createEffect, createSignal, For } from "solid-js-1"
import { createComponent, insert, render } from "solid-js-1/web"
import { createVirtualizer } from "@tanstack/solid-virtual"
import {
  createTanstackTextLayer,
  createTextLayer,
} from "../../../src/solid/index.ts"
import { dot, layerOptions, mountListApp } from "./shared.ts"

export function mountList(
  kind: string,
  host: HTMLElement,
  options: ListOptions,
) {
  return mountListApp(host, (ready) =>
    render(() => {
      const [count, setCount] = createSignal(options.count)
      const track = document.createElement("div")
      track.id = "track"
      const common = layerOptions(options, () => track)
      const v =
        kind === "tanstack" &&
        createVirtualizer({
          get count() {
            return count()
          },
          get paddingEnd() {
            return options.paddingEnd?.(count()) ?? 0
          },
          getScrollElement: () => host,
          estimateSize: () => options.ROW,
        })
      const layer = v
        ? createTanstackTextLayer(v, { ...common, count })
        : createTextLayer({ ...common, count, scrollElement: () => host })
      createEffect(() => {
        track.style.height =
          (v ? v.getTotalSize() : count() * options.ROW) + "px"
        const current = layer()
        if (current) ready(current, (n) => queueMicrotask(() => setCount(n)))
      })
      if (v) {
        const rows = track.appendChild(document.createElement("div"))
        rows.id = "deco"
        insert(
          rows,
          createComponent(
            For<ReturnType<typeof v.getVirtualItems>, HTMLDivElement>,
            {
              get each() {
                return v.getVirtualItems()
              },
              children(item) {
                const row = document.createElement("div")
                row.className = item.index % 2 ? "d odd" : "d"
                row.style.setProperty("--dot", dot(item.index))
                createEffect(() => {
                  row.style.top = item.start + "px"
                })
                return row
              },
            },
          ),
        )
      }
      return track
    }, host),
  )
}
