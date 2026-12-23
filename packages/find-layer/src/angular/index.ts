import {
  afterEveryRender,
  afterNextRender,
  afterRenderEffect,
  untracked,
  DestroyRef,
  Injector,
  inject,
  signal,
  type ElementRef,
  type Signal,
} from "@angular/core"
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

type ElementQuery<T = HTMLElement> = () => ElementRef<T> | T | undefined

export interface InjectTextLayerOptions extends Omit<
  LayerOptions,
  "container" | "scrollElement"
> {
  container: ElementQuery
  scrollElement: ElementQuery<HTMLElement | Window>
}

export interface InjectTanstackTextLayerOptions extends Omit<
  TanstackOptions,
  "container"
> {
  container: ElementQuery
}

export interface InjectVirtuaTextLayerOptions extends Omit<
  VirtuaOptions,
  "container" | "scrollElement"
> {
  container: ElementQuery
  scrollElement: ElementQuery
}

function element<T extends HTMLElement | Window>(query: ElementQuery<T>) {
  const value = query()
  return value && "nativeElement" in value ? value.nativeElement : value
}

function injectLayer(source: Source) {
  const layer = signal<TextLayer | null>(null)
  const injector = inject(Injector)
  // Angular can run an app's effects later than the next frame.
  const binding = bindLayer(source, layer.set, (callback) => {
    const ref = untracked(() => afterNextRender(callback, { injector }))
    return () => ref.destroy()
  })
  afterRenderEffect(() => {
    const next = binding.read()
    untracked(() => binding.sync(next))
  })
  // Decorator-based view queries are plain fields, so they don't notify the effect.
  afterEveryRender(() => binding.sync(binding.read()))
  inject(DestroyRef).onDestroy(binding.destroy)
  return layer.asReadonly()
}

/** Mounts a text layer after render in the component's injection context. */
export function injectTextLayer(
  options: InjectTextLayerOptions,
): Signal<TextLayer | null> {
  return injectLayer(
    textSource({
      ...options,
      container: () => element(options.container),
      scrollElement: () => element(options.scrollElement),
      getText: (i) => options.getText(i),
    }),
  )
}

/** Reads the count and measurements from Angular's injectVirtualizer signal. */
export function injectTanstackTextLayer(
  virtualizer: () => TanstackVirtualizer,
  options: InjectTanstackTextLayerOptions,
): Signal<TextLayer | null> {
  return injectLayer(
    tanstackSource(virtualizer, {
      ...options,
      container: () => element(options.container),
      getText: (i) => options.getText(i),
    }),
  )
}

/** Mounts a text layer using a view query for virtua's virtualizer. */
export function injectVirtuaTextLayer(
  options: InjectVirtuaTextLayerOptions,
): Signal<TextLayer | null> {
  return injectLayer(
    virtuaSource({
      ...options,
      container: () => element(options.container),
      scrollElement: () => element(options.scrollElement),
      getText: (i) => options.getText(i),
    }),
  )
}
