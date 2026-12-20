import { onMount } from "svelte"
import {
  fromStore,
  readonly,
  toStore,
  writable,
  type Readable,
} from "svelte/store"
import type { TextLayer } from "../core/text-layer"
import type { TanstackVirtualizer } from "../adapters/tanstack-virtual"
import {
  bindLayer,
  tanstackSource,
  textSource,
  virtuaSource,
  type LayerOptions,
  type Source,
  type TanstackOptions,
  type VirtuaOptions,
} from "../adapters/binding"

export type {
  LayerOptions as CreateTextLayerOptions,
  TanstackOptions as CreateTanstackTextLayerOptions,
  VirtuaOptions as CreateVirtuaTextLayerOptions,
}

function createLayer(source: Source) {
  const layer = writable<TextLayer | null>(null)
  onMount(() => {
    const binding = bindLayer(source, layer.set)
    const unsubscribe = toStore(binding.read).subscribe(binding.sync)
    return () => {
      unsubscribe()
      binding.destroy()
    }
  })
  return readonly(layer)
}

/** Mounts a text layer and follows the count returned by a reactive getter. */
export function createTextLayer(
  options: LayerOptions,
): Readable<TextLayer | null> {
  return createLayer(textSource(options))
}

/** Reads row positions and the count from a Svelte Virtual store. */
export function createTanstackTextLayer(
  virtualizer: Readable<TanstackVirtualizer>,
  options: TanstackOptions,
): Readable<TextLayer | null> {
  const state = fromStore(virtualizer)
  return createLayer(tanstackSource(() => state.current, options))
}

/** Mounts a text layer using the handle from virtua's bind:this. */
export function createVirtuaTextLayer(
  options: VirtuaOptions,
): Readable<TextLayer | null> {
  return createLayer(virtuaSource(options))
}
