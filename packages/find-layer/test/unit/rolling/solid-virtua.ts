import {
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
} from "solid-js"
import { createComponent, insert, render } from "@solidjs/web"
import {
  Virtualizer,
  type VirtualizerHandle,
  type VirtualizerProps,
} from "virtua/solid"
import type { TextLayer } from "find-layer"
import {
  createTextLayer,
  createVirtuaTextLayer,
} from "../../../src/solid/index.ts"
import {
  coreSizes,
  layerOptions,
  toStarts,
  type Edit,
  type Line,
  type ListProps,
  type Log,
} from "./shared.ts"

export function mountLog({ kind, mode, host, ...props }: ListProps): Log {
  const [lines, setLines] = createSignal(props.lines)
  const edits: Edit[] = []
  let read!: () => TextLayer | null
  const destroy = render(() => {
    const count = createMemo(() => lines().length)
    const track = document.createElement("div")
    track.id = "track"
    let handle: VirtualizerHandle | undefined
    const inputs = {
      ...layerOptions(mode, lines),
      count,
      container: () => track,
      scrollElement: () => host,
    }
    // Render effects run before the layer's effect takes a new count.
    createRenderEffect(lines, () => {
      for (const edit of edits.splice(0)) edit(read()!)
    })
    if (kind !== "virtua") {
      read = createTextLayer({ ...inputs, ...coreSizes(mode, lines) })
      createEffect(
        () => toStarts(lines()).at(-1),
        (height) => {
          track.style.height = height + "px"
        },
      )
      return track
    }
    const layer = createVirtuaTextLayer({ ...inputs, handle: () => handle })
    read = layer
    insert(
      track,
      createComponent<VirtualizerProps<Line>>(Virtualizer, {
        // Solid compiles a ref binding into a callback before it reaches the component.
        ref: ((value: VirtualizerHandle) => {
          handle = value
        }) as unknown as VirtualizerHandle,
        scrollRef: host,
        get data() {
          return lines()
        },
        onResize: () => layer()?.measure(),
        children(line) {
          const text = document.createElement("div")
          text.className = "text"
          text.dataset.id = String(line.id)
          text.style.height = line.size + "px"
          if (mode === "wrap") text.textContent = line.text
          return text
        },
      }),
    )
    return track
  }, host)
  return {
    layer: () => read(),
    change(next, edit, order) {
      if (order === "layer") edit(read()!)
      if (order !== "layer") edits.push(edit)
      setLines(next)
    },
    destroy,
  }
}
