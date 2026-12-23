import {
  batch,
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  For,
  untrack,
} from "solid-js-1"
import { createComponent, insert, render } from "solid-js-1/web"
import { createVirtualizer } from "@tanstack/solid-virtual"
import type { TextLayer } from "find-layer"
import {
  createTanstackTextLayer,
  createTextLayer,
} from "../../../src/solid/index.ts"
import {
  coreSizes,
  layerOptions,
  ROW,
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
    // Render effects run before the layer's effect takes a new count.
    createRenderEffect(() => {
      lines()
      for (const edit of edits.splice(0)) untrack(() => edit(read()!))
    })
    const options = { ...layerOptions(mode, lines), container: () => track }
    const virtualizer =
      kind === "tanstack" &&
      createVirtualizer({
        get count() {
          return lines().length
        },
        get getItemKey() {
          const rows = lines()
          return (i: number) => rows[i].id
        },
        getScrollElement: () => host,
        estimateSize: () => ROW,
        overscan: 3,
      })
    read = virtualizer
      ? createTanstackTextLayer(virtualizer, { ...options, count })
      : createTextLayer({
          ...options,
          ...coreSizes(mode, lines),
          count,
          scrollElement: () => host,
        })
    createEffect(() => {
      const height = virtualizer
        ? virtualizer.getTotalSize()
        : toStarts(lines()).at(-1)
      track.style.height = height + "px"
    })
    if (virtualizer)
      insert(
        track,
        createComponent(
          For<ReturnType<typeof virtualizer.getVirtualItems>, HTMLDivElement>,
          {
            get each() {
              return virtualizer.getVirtualItems()
            },
            children(item) {
              const row = document.createElement("div")
              const text = row.appendChild(document.createElement("div"))
              row.style.cssText = "position:absolute;left:0;right:0"
              text.className = "text"
              createEffect(() => {
                const line: Line | undefined = lines()[item.index]
                if (!line) return
                row.dataset.index = String(item.index)
                row.style.top = item.start + "px"
                text.dataset.id = String(line.id)
                text.style.height = line.size + "px"
                text.textContent = mode === "wrap" ? line.text : ""
                queueMicrotask(() => virtualizer.measureElement(row))
              })
              return row
            },
          },
        ),
      )
    return track
  }, host)
  return {
    layer: () => read(),
    change(next, edit, order) {
      if (order === "layer") edit(read()!)
      if (order === "effect") edits.push(edit)
      batch(() => {
        setLines(next)
        if (order === "rows") edit(read()!)
      })
    },
    destroy,
  }
}
