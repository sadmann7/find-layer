import type { ListOptions } from "./shared.ts"
import { computed, createApp, h, ref, shallowRef, watch } from "vue"
import { useVirtualizer } from "@tanstack/vue-virtual"
import { Virtualizer } from "virtua/vue"
import {
  useTanstackTextLayer,
  useTextLayer,
  useVirtuaTextLayer,
} from "../../../src/vue/index.ts"
import { dot, layerOptions, mountListApp } from "./shared.ts"

export function mountList(
  kind: string,
  host: HTMLElement,
  options: ListOptions,
) {
  return mountListApp(host, (ready) => {
    const app = createApp({
      setup() {
        const count = ref(options.count)
        const track = ref<HTMLElement | null>(null)
        const common = layerOptions(options, track)
        const props = { ...common, count, scrollElement: host }
        const handle = shallowRef(null)
        const data = computed(() => Array.from({ length: count.value }))
        const v =
          kind === "tanstack" &&
          useVirtualizer(
            computed(() => ({
              count: count.value,
              getScrollElement: () => host,
              estimateSize: () => options.ROW,
            })),
          )
        const layer = v
          ? useTanstackTextLayer(v, common)
          : kind === "virtua"
            ? useVirtuaTextLayer({ ...props, handle })
            : useTextLayer(props)
        watch(layer, (value) => {
          if (value)
            ready(value, (n) => {
              count.value = n
            })
        })
        function row(index: number, top?: number) {
          return h("div", {
            class: [top == null ? "dv" : "d", { odd: index % 2 }],
            key: index,
            style: {
              "--dot": dot(index),
              top: top == null ? undefined : top + "px",
              height: options.ROW + "px",
            },
          })
        }
        return () =>
          h(
            "div",
            {
              id: "track",
              ref: track,
              style: {
                height:
                  (v ? v.value.getTotalSize() : count.value * options.ROW) +
                  "px",
              },
            },
            v
              ? v.value
                  .getVirtualItems()
                  .map((item) => row(item.index, item.start))
              : kind === "virtua"
                ? h(
                    Virtualizer,
                    {
                      ref: handle,
                      scrollRef: host,
                      data: data.value,
                      itemSize: options.ROW,
                      onResize: () => layer.value?.measure(),
                    },
                    { default: ({ index }: { index: number }) => row(index) },
                  )
                : undefined,
          )
      },
    })
    app.mount(host)
    return () => app.unmount()
  })
}
