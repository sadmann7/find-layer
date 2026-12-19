import type { ListOptions } from "./shared.ts"
import { mount, unmount } from "svelte"
import List from "./List.svelte"
import { mountListApp } from "./shared.ts"

export function mountList(
  kind: string,
  host: HTMLElement,
  options: ListOptions,
) {
  return mountListApp(host, (ready) => {
    const app = mount(List, {
      target: host,
      props: { kind, host, options, ready },
    })
    return () => unmount(app)
  })
}
