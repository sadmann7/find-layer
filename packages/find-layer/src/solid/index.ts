import * as Solid from "solid-js"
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
  VirtuaOptions as CreateVirtuaTextLayerOptions,
}

export interface CreateTanstackTextLayerOptions extends TanstackOptions {
  /** The same reactive count getter used by Solid Virtual. */
  count: Solid.Accessor<number>
}

function createLayer(source: Source) {
  // Cleanup clears the layer inside Solid 2's owned scope.
  const [layer, setLayer] = Solid.createSignal<TextLayer | null>(null, {
    ownedWrite: true,
  })
  const binding = bindLayer(source, setLayer)
  const { createEffect } = Solid
  // Solid 2 separates the tracked read from the untracked effect.
  if ("onSettled" in Solid) createEffect(binding.read, binding.sync)
  else {
    const effect = createEffect as unknown as (fn: () => void) => void
    effect(() => {
      const next = binding.read()
      Solid.untrack(() => binding.sync(next))
    })
  }
  Solid.onCleanup(binding.destroy)
  return layer
}

/** Mounts a text layer and follows the count signal until disposal. */
export function createTextLayer(
  options: LayerOptions,
): Solid.Accessor<TextLayer | null> {
  return createLayer(textSource(options))
}

/** Follows the count signal and reads row positions from Solid Virtual. */
export function createTanstackTextLayer(
  virtualizer: TanstackVirtualizer,
  options: CreateTanstackTextLayerOptions,
): Solid.Accessor<TextLayer | null> {
  const source = tanstackSource(() => virtualizer, options)
  const { getVirtualItems } = virtualizer as {
    getVirtualItems?(): readonly { start: number }[]
  }
  return createLayer({
    ...source,
    count() {
      // Reading the starts tracks rows that move without a new count.
      getVirtualItems?.().forEach((item) => item.start)
      return options.count()
    },
  })
}

/** Mounts a text layer using a virtua handle accessor. */
export function createVirtuaTextLayer(
  options: VirtuaOptions,
): Solid.Accessor<TextLayer | null> {
  return createLayer(virtuaSource(options))
}
