import {
  onMounted,
  onUnmounted,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
  type ShallowRef,
} from "vue"
import type { TextLayer } from "../core/text-layer"
import type { TanstackVirtualizer } from "../adapters/tanstack-virtual"
import type { VirtuaHandle } from "../adapters/virtua"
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

type RefOrGetter<T> = MaybeRefOrGetter<T | null | undefined>

export interface UseTextLayerOptions extends Omit<
  LayerOptions,
  "container" | "scrollElement" | "count"
> {
  container: RefOrGetter<HTMLElement>
  scrollElement: RefOrGetter<HTMLElement | Window>
  count: MaybeRefOrGetter<number>
}

export interface UseTanstackTextLayerOptions extends Omit<
  TanstackOptions,
  "container"
> {
  container: RefOrGetter<HTMLElement>
}

export interface UseVirtuaTextLayerOptions extends Omit<
  VirtuaOptions,
  "container" | "scrollElement" | "count" | "handle"
> {
  container: RefOrGetter<HTMLElement>
  scrollElement: RefOrGetter<HTMLElement>
  handle: RefOrGetter<VirtuaHandle>
  count: MaybeRefOrGetter<number>
}

function useLayer(source: Source) {
  const layer = shallowRef<TextLayer | null>(null)
  const binding = bindLayer(source, (value) => {
    layer.value = value
  })
  onMounted(() => {
    watch(binding.read, binding.sync, { immediate: true, flush: "post" })
  })
  onUnmounted(binding.destroy)
  return layer
}

/** Mounts a text layer and follows the row count until unmount. */
export function useTextLayer(
  options: UseTextLayerOptions,
): ShallowRef<TextLayer | null> {
  return useLayer(
    textSource({
      ...options,
      container: () => toValue(options.container),
      scrollElement: () => toValue(options.scrollElement),
      count: () => toValue(options.count),
      getText: (i) => options.getText(i),
    }),
  )
}

/** Reads row positions and the count from Vue's TanStack Virtual ref. */
export function useTanstackTextLayer(
  virtualizer: MaybeRefOrGetter<TanstackVirtualizer>,
  options: UseTanstackTextLayerOptions,
): ShallowRef<TextLayer | null> {
  return useLayer(
    tanstackSource(() => toValue(virtualizer), {
      ...options,
      container: () => toValue(options.container),
      getText: (i) => options.getText(i),
    }),
  )
}

/** Mounts a text layer using a virtua handle ref or getter. */
export function useVirtuaTextLayer(
  options: UseVirtuaTextLayerOptions,
): ShallowRef<TextLayer | null> {
  return useLayer(
    virtuaSource({
      ...options,
      container: () => toValue(options.container),
      scrollElement: () => toValue(options.scrollElement),
      handle: () => toValue(options.handle),
      count: () => toValue(options.count),
      getText: (i) => options.getText(i),
    }),
  )
}
