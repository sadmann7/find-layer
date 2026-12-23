import { mount, unmount } from "svelte"
import LogList from "./Log.svelte"
import type { Edit, Line, ListProps, Log } from "./shared.ts"

export function mountLog(props: ListProps): Log {
  let list!: { layer: Log["layer"]; setLines(lines: Line[], edit?: Edit): void }
  const app = mount(LogList, {
    target: props.host,
    props: {
      ...props,
      ready(value: typeof list) {
        list = value
      },
    },
  })
  return {
    layer: () => list.layer(),
    change(next, edit, order) {
      if (order === "layer") edit(list.layer()!)
      list.setLines(next, order === "effect" ? edit : undefined)
      if (order === "rows") edit(list.layer()!)
    },
    destroy: () => unmount(app),
  }
}
