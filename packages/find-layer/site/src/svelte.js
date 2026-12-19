import { mount, unmount } from "svelte"
import List from "./List.svelte"
import { mountListApp } from "./shared"

export function mountList(kind, host, options) {
  return mountListApp(host, (ready) => {
    const app = mount(List, {
      target: host,
      props: { kind, host, options, ready },
    })
    return () => unmount(app)
  })
}
