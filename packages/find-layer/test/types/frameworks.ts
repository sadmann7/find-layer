import { type ElementRef, type Signal, viewChild } from "@angular/core"
import { injectVirtualizer } from "@tanstack/angular-virtual"
import { createVirtualizer as solidVirtualizer } from "@tanstack/solid-virtual"
import { createVirtualizer as svelteVirtualizer } from "@tanstack/svelte-virtual"
import { useVirtualizer } from "@tanstack/vue-virtual"
import { createSignal } from "solid-js"
import { get } from "svelte/store"
import { ref, shallowRef } from "vue"
import { Virtualizer } from "virtua/angular"
import type { VirtualizerHandle as SolidHandle } from "virtua/solid"
import type { VirtualizerHandle as SvelteHandle } from "virtua/svelte"
import type { VirtualizerHandle as VueHandle } from "virtua/vue"
import type { TextLayer } from "find-layer"
import * as angular from "find-layer/angular"
import * as solid from "find-layer/solid"
import * as svelte from "find-layer/svelte"
import * as vue from "find-layer/vue"

const rows = ["first", "second"]
const text = { getText: (i: number) => rows[i], rowHeight: 28 }
const options = {
  count: rows.length,
  getScrollElement: () => document.getElementById("viewport"),
  estimateSize: () => 28,
}

export function vueList() {
  const container = ref<HTMLDivElement | null>(null)
  const props = {
    ...text,
    container,
    count: ref(rows.length),
    scrollElement: options.getScrollElement,
  }
  const v = useVirtualizer(options)
  vue.useTanstackTextLayer(v, { ...text, container }).value?.update(0)
  vue.useTextLayer(props).value?.insert(0)
  const handle = shallowRef<VueHandle>()
  vue.useVirtuaTextLayer({ ...props, handle }).value?.measure()
}

function container() {
  return document.getElementById("track")
}

export function svelteList(handle: SvelteHandle | undefined) {
  const props = {
    ...text,
    container,
    count: () => rows.length,
    scrollElement: options.getScrollElement,
  }
  const v = svelteVirtualizer(options)
  get(svelte.createTanstackTextLayer(v, { ...text, container }))?.update(0)
  get(svelte.createTextLayer(props))?.remove(0)
  get(
    svelte.createVirtuaTextLayer({ ...props, handle: () => handle }),
  )?.measure()
}

export function solidList(handle: SolidHandle | undefined) {
  const [count] = createSignal(rows.length)
  const props = {
    ...text,
    container,
    count,
    scrollElement: options.getScrollElement,
  }
  const v = solidVirtualizer(options)
  solid
    .createTanstackTextLayer(v, { ...text, container, count })()
    ?.update(0)
  solid.createTextLayer(props)()?.setColumns([0])
  solid
    .createVirtuaTextLayer({ ...props, handle: () => handle })()
    ?.measure()
}

export class AngularList {
  container = viewChild<ElementRef<HTMLDivElement>>("track")
  scrollElement = viewChild<ElementRef<HTMLDivElement>>("viewport")
  handle = viewChild(Virtualizer)
  props = {
    ...text,
    container: this.container,
    count: () => rows.length,
    scrollElement: this.scrollElement,
  }
  v = injectVirtualizer(() => ({
    count: rows.length,
    scrollElement: this.scrollElement(),
    estimateSize: () => 28,
  }))
  tanstack = angular.injectTanstackTextLayer(this.v, {
    ...text,
    container: this.container,
  })
  core: Signal<TextLayer | null> = angular.injectTextLayer(this.props)
  virtua = angular.injectVirtuaTextLayer({ ...this.props, handle: this.handle })
}
