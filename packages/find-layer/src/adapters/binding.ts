import {
  createTextLayer,
  type TextLayer,
  type TextLayerOptions,
} from "../core/text-layer"
import {
  createTanstackTextLayer,
  type TanstackTextLayerOptions,
  type TanstackVirtualizer,
} from "./tanstack-virtual"
import {
  createVirtuaTextLayer,
  type VirtuaHandle,
  type VirtuaTextLayerOptions,
} from "./virtua"

type Getter<T> = () => T | null | undefined

export interface LayerOptions extends Omit<
  TextLayerOptions,
  "container" | "scrollElement" | "count"
> {
  container: Getter<HTMLElement>
  scrollElement: Getter<HTMLElement | Window>
  count: () => number
}

export interface TanstackOptions extends Omit<
  TanstackTextLayerOptions,
  "container"
> {
  container: Getter<HTMLElement>
}

export interface VirtuaOptions extends Omit<
  VirtuaTextLayerOptions,
  "container" | "scrollElement" | "count"
> {
  container: Getter<HTMLElement>
  scrollElement: Getter<HTMLElement>
  handle: Getter<VirtuaHandle>
  count: () => number
}

interface Handle {
  layer: TextLayer
  refresh?(count: number): void
  destroy(): void
}

export interface Source {
  count(): number
  mount(): Handle | undefined
}

export function textSource(options: LayerOptions): Source {
  return {
    count: options.count,
    mount() {
      const container = options.container()
      const scrollElement = options.scrollElement()
      if (!container || !scrollElement) return
      const layer = createTextLayer({
        ...options,
        container,
        scrollElement,
        count: options.count(),
        getText: (i) => options.getText(i),
      })
      return { layer, destroy: () => layer.destroy() }
    },
  }
}

export function tanstackSource(
  virtualizer: () => TanstackVirtualizer,
  options: TanstackOptions,
): Source {
  return {
    count: () => virtualizer().options.count,
    mount() {
      const container = options.container()
      const instance = virtualizer()
      if (!container || !(options.scrollElement ?? instance.scrollElement))
        return
      const handle = createTanstackTextLayer(instance, {
        ...options,
        container,
        getText: (i) => options.getText(i),
      })
      return {
        ...handle,
        refresh(count) {
          if (options.rowHeight !== undefined || handle.layer.count !== count) {
            handle.refresh()
            return
          }
          // Padding can keep the total size unchanged after a middle edit.
          instance.getTotalSize()
          handle.layer.measure()
        },
      }
    },
  }
}

export function virtuaSource(options: VirtuaOptions): Source {
  return {
    count: options.count,
    mount() {
      const handle = options.handle()
      const container = options.container()
      const scrollElement = options.scrollElement()
      if (!handle || !container || !scrollElement) return
      return createVirtuaTextLayer(handle, {
        ...options,
        container,
        scrollElement,
        count: options.count(),
        getText: (i) => options.getText(i),
      })
    },
  }
}

export function bindLayer(
  source: Source,
  publish: (layer: TextLayer | null) => void,
) {
  let handle: Handle | undefined
  let previousCount: number | undefined
  let frame = 0

  function sync(count: number) {
    if (handle && count === previousCount) return
    previousCount = count
    if (!handle) {
      handle = source.mount()
      if (handle) publish(handle.layer)
      // Virtualizers can fill their scroll element a frame after mount.
      else if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          sync(source.count())
        })
      return
    }
    // A middle edit can update the layer count before the virtualizer measures the new rows.
    if (handle.refresh) handle.refresh(count)
    else if (count !== handle.layer.count) handle.layer.setCount(count)
  }

  function destroy() {
    if (frame) cancelAnimationFrame(frame)
    handle?.destroy()
    publish(null)
  }

  return { sync, destroy }
}
