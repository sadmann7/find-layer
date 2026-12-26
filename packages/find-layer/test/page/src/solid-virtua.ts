import type { ListOptions } from "./shared.ts"
import { createEffect, createMemo, createSignal } from "solid-js"
import { createComponent, insert, render } from "@solidjs/web"
import {
  Virtualizer,
  type VirtualizerHandle,
  type VirtualizerProps,
} from "virtua/solid"
import { createVirtuaTextLayer } from "../../../src/solid/index.ts"
import { dot, layerOptions, mountListApp } from "./shared.ts"

export function mountList(
  _kind: string,
  host: HTMLElement,
  options: ListOptions,
) {
  return mountListApp(host, (ready) =>
    render(() => {
      const [count, setCount] = createSignal(options.count)
      const data = createMemo(() =>
        Array.from({ length: count() }, (_, i) => i),
      )
      const track = document.createElement("div")
      track.id = "track"
      let handle: VirtualizerHandle | undefined
      const layer = createVirtuaTextLayer({
        ...layerOptions(options, () => track),
        count,
        scrollElement: () => host,
        handle: () => handle,
      })
      createEffect(layer, (value) => {
        if (value) ready(value, setCount)
      })
      insert(
        track,
        createComponent<VirtualizerProps<number>>(Virtualizer, {
          // Solid compiles a ref binding into a callback before it reaches the component.
          ref: ((value: VirtualizerHandle) => {
            handle = value
          }) as unknown as VirtualizerHandle,
          scrollRef: host,
          itemSize: options.ROW,
          get data() {
            return data()
          },
          onResize: () => layer()?.measure(),
          children(index) {
            const row = document.createElement("div")
            row.className = index % 2 ? "dv odd" : "dv"
            row.style.setProperty("--dot", dot(index))
            row.style.height = options.ROW + "px"
            return row
          },
        }),
      )
      return track
    }, host),
  )
}
