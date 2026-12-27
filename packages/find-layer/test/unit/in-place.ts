import { createApp, h, reactive, ref } from "vue"
import { useTextLayer } from "../../src/vue/index.ts"

const nextFrame = () =>
  new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  )

export async function sortInPlace(host: HTMLElement) {
  const rows = reactive<string[]>([])
  let layer!: ReturnType<typeof useTextLayer>
  createApp({
    setup() {
      const track = ref<HTMLElement>()
      layer = useTextLayer({
        container: track,
        scrollElement: () => host,
        count: () => rows.length,
        rowHeight: 28,
        getText: (i) => rows[i],
      })
      return () =>
        h("div", { ref: track, style: `height:${rows.length * 28}px` })
    },
  }).mount(host)
  await nextFrame()
  rows.push("c", "a", "b")
  await nextFrame()
  rows.sort()
  await nextFrame()
  return rows.map((_, i) => layer.value!.rows.heldText(i))
}
