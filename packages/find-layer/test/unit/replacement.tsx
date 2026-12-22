// oxlint-disable-next-line import/no-unassigned-import -- Angular needs the JIT compiler for the browser fixture.
import "@angular/compiler"
import { runInInjectionContext, signal } from "@angular/core"
import { createApplication } from "@angular/platform-browser"
import React from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { createRoot as solidRoot, createSignal } from "solid-js"
import { mount, unmount } from "svelte"
import { writable } from "svelte/store"
import { createApp, shallowRef } from "vue"
import type { TextLayer } from "find-layer"
import { injectTextLayer } from "../../src/angular/index.ts"
import { useTextLayer } from "../../src/react/index.ts"
import {
  createTextLayer,
  createTanstackTextLayer,
} from "../../src/solid/index.ts"
import { useTextLayer as useVueLayer } from "../../src/vue/index.ts"
import Replacement from "./Replacement.svelte"

interface Targets {
  container?: HTMLElement
  scrollElement: HTMLElement
}

const options = { count: () => 1, getText: () => "match", rowHeight: 20 }

async function mountBinding(kind: string, host: HTMLElement, initial: Targets) {
  if (kind === "vue") {
    const targets = shallowRef(initial)
    let read!: () => TextLayer | null
    const app = createApp({
      setup() {
        const layer = useVueLayer({
          ...options,
          container: () => targets.value.container,
          scrollElement: () => targets.value.scrollElement,
        })
        read = () => layer.value
        return () => null
      },
    })
    app.mount(host)
    return {
      read,
      update(next: Targets) {
        targets.value = next
      },
      destroy: () => app.unmount(),
    }
  }
  if (kind === "svelte") {
    const targets = writable(initial)
    let read!: () => TextLayer | null
    const app = mount(Replacement, {
      target: host,
      props: {
        targets,
        options,
        ready(get: typeof read) {
          read = get
        },
      },
    })
    return { read, update: targets.set, destroy: () => unmount(app) }
  }
  if (kind === "solid" || kind === "solid-tanstack") {
    return solidRoot((destroy) => {
      const [targets, update] = createSignal(initial)
      const common = { ...options, container: () => targets().container }
      const scrollElement = () => targets().scrollElement
      const virtualizer = {
        options: { count: 1, getScrollElement: scrollElement },
        scrollElement: initial.scrollElement,
        measurementsCache: [],
        getTotalSize: () => 20,
        scrollToIndex() {},
      }
      const read =
        kind === "solid-tanstack"
          ? createTanstackTextLayer(virtualizer, common)
          : createTextLayer({ ...common, scrollElement })
      return { read, update, destroy }
    })
  }
  if (kind === "angular") {
    const app = await createApplication()
    const targets = signal(initial)
    const read = runInInjectionContext(app.injector, () =>
      injectTextLayer({
        ...options,
        container: () => targets().container,
        scrollElement: () => targets().scrollElement,
      }),
    )
    return {
      read,
      update(next: Targets) {
        targets.set(next)
      },
      destroy: () => app.destroy(),
    }
  }
  const root = createRoot(host)
  let layer: TextLayer | null = null
  function List({ container, scrollElement }: Targets) {
    const containerRef = React.useRef<HTMLDivElement>(null)
    layer = useTextLayer({
      ...options,
      count: 1,
      containerRef,
      scrollRef: { current: scrollElement },
    })
    return container && <div key={container.id} ref={containerRef} />
  }
  function update(next: Targets) {
    flushSync(() => root.render(<List {...next} />))
  }
  update(initial)
  return { read: () => layer, update, destroy: () => root.unmount() }
}

function element(id: string) {
  const el = document.body.appendChild(document.createElement("div"))
  el.id = id
  return el
}

export async function exercise(kind: string) {
  const host = document.body.appendChild(document.createElement("div"))
  const first = element("first")
  const second = element("second")
  const scrollElement = element("old")
  const replacement = element("new")
  const { read, update, destroy } = await mountBinding(kind, host, {
    container: first,
    scrollElement,
  })
  async function settle(ready: (layer: TextLayer | null) => boolean) {
    for (let i = 0; i < 20; i++) {
      await new Promise(requestAnimationFrame)
      if (ready(read())) break
    }
    return read()
  }
  const original = await settle(Boolean)
  const range = original?.select(0, 0, 0, 5)
  update({ container: first, scrollElement })
  const stable =
    (await settle(() => true)) === original && range?.toString() === "match"
  update({ container: second, scrollElement })
  const moved = await settle((layer) => !!layer && layer !== original)
  const reattached =
    !!moved && moved.element.isConnected && !original?.element.parentNode
  update({ container: second, scrollElement: replacement })
  const scrolled = await settle((layer) => !!layer && layer !== moved)
  const rebound = !!scrolled?.element.isConnected && !moved?.element.parentNode
  update({ scrollElement: replacement })
  const detached =
    (await settle((layer) => !layer)) === null && !scrolled?.element.parentNode
  update({ container: second, scrollElement: replacement })
  const returned = await settle((layer) => !!layer && layer !== scrolled)
  const restored =
    returned !== scrolled &&
    returned?.element.isConnected &&
    returned.element.textContent.replaceAll("\x1f", "") === "match"
  await destroy()
  return {
    stable,
    reattached,
    rebound,
    detached,
    restored,
    cleaned: !returned?.element.parentNode,
  }
}
