import { computed, createApp, h, shallowRef, watch } from "vue"
import { useVirtualizer } from "@tanstack/vue-virtual"
import { Virtualizer } from "virtua/vue"
import type { TextLayer } from "find-layer"
import {
  useTanstackTextLayer,
  useTextLayer,
  useVirtuaTextLayer,
} from "../../../src/vue/index.ts"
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
  const lines = shallowRef(props.lines)
  const edits: Edit[] = []
  let read!: () => TextLayer | null
  const app = createApp({
    setup() {
      const track = shallowRef<HTMLElement | null>(null)
      const handle = shallowRef(null)
      watch(lines, () => {
        for (const edit of edits.splice(0)) edit(read()!)
      })
      const count = computed(() => lines.value.length)
      const options = {
        ...layerOptions(mode, () => lines.value),
        container: track,
      }
      const virtualizer =
        kind === "tanstack" &&
        useVirtualizer(
          computed(() => {
            const rows = lines.value
            return {
              count: rows.length,
              getScrollElement: () => host,
              getItemKey: (i: number) => rows[i].id,
              estimateSize: () => ROW,
              overscan: 3,
            }
          }),
        )
      const inputs = { ...options, count, scrollElement: host }
      const layer = virtualizer
        ? useTanstackTextLayer(virtualizer, options)
        : kind === "virtua"
          ? useVirtuaTextLayer({ ...inputs, handle })
          : useTextLayer({ ...inputs, ...coreSizes(mode, () => lines.value) })
      read = () => layer.value

      function row(line: Line) {
        return h(
          "div",
          {
            class: "text",
            key: line.id,
            "data-id": line.id,
            style: { height: line.size + "px" },
          },
          mode === "wrap" ? line.text : undefined,
        )
      }
      function rows() {
        if (virtualizer)
          return virtualizer.value.getVirtualItems().map((item) =>
            h(
              "div",
              {
                key: String(item.key),
                ref: (el) =>
                  virtualizer.value.measureElement(el as HTMLElement | null),
                "data-index": item.index,
                style: {
                  position: "absolute",
                  top: item.start + "px",
                  left: 0,
                  right: 0,
                },
              },
              [row(lines.value[item.index])],
            ),
          )
        if (kind !== "virtua") return
        return h(
          Virtualizer,
          {
            ref: handle,
            scrollRef: host,
            data: lines.value,
            onResize: () => layer.value?.measure(),
          },
          { default: ({ item }: { item: Line }) => row(item) },
        )
      }
      return () => {
        const height = virtualizer
          ? virtualizer.value.getTotalSize()
          : toStarts(lines.value).at(-1)
        return h(
          "div",
          {
            ref: track,
            id: "track",
            style: kind === "virtua" ? undefined : { height: height + "px" },
          },
          rows(),
        )
      }
    },
  })
  app.mount(host)
  return {
    layer: () => read(),
    change(next, edit, order) {
      if (order === "layer") edit(read()!)
      if (order === "effect") edits.push(edit)
      lines.value = next
      if (order === "rows") edit(read()!)
    },
    destroy: () => app.unmount(),
  }
}
