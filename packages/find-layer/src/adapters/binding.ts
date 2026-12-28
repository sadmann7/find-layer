import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { createTextLayer } from "./layer"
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
import { boundRows, followRows, type RowFollower } from "./edits"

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
  /** Follows rows that moved without a new count. */
  follow?(): void
  destroy(): void
}

export interface Source {
  count(): number
  getText: TextLayerOptions["getText"]
  container: Getter<HTMLElement>
  scrollElement: Getter<Element | Window>
  mount(): Handle | undefined
}

export function textSource(options: LayerOptions): Source {
  return {
    count: options.count,
    getText: options.getText,
    container: options.container,
    scrollElement: options.scrollElement,
    mount() {
      const container = options.container()
      const scrollElement = options.scrollElement()
      if (!container || !scrollElement) return
      const layer = createTextLayer({
        ...options,
        ...boundRows(
          options.count,
          options.getRowStart,
          options.getRowSize,
          options.rowHeight,
        ),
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
  function scrollElement() {
    if (options.scrollElement) return options.scrollElement
    const instance = virtualizer()
    const config = instance.options as {
      getScrollElement?: Getter<HTMLElement | Window>
    }
    return config.getScrollElement
      ? config.getScrollElement()
      : (instance.scrollElement as HTMLElement | Window | null)
  }
  return {
    count: () => virtualizer().options.count,
    getText: options.getText,
    container: options.container,
    scrollElement,
    mount() {
      const container = options.container()
      const instance = virtualizer()
      const scroller = scrollElement()
      if (!container || !scroller) return
      const handle = createTanstackTextLayer(instance, {
        ...options,
        scrollElement: scroller,
        container,
        getText: (i) => options.getText(i),
      })
      return {
        ...handle,
        follow() {
          // After an edit, this waits for the virtualizer to take the new rows.
          if (handle.layer.count === instance.options.count) handle.refresh()
        },
        refresh(count) {
          if (options.rowHeight !== undefined || handle.layer.count !== count) {
            handle.refresh()
            return
          }
          // Padding can keep the total size unchanged after a middle edit.
          handle.layer.measure()
        },
      }
    },
  }
}

export function virtuaSource(options: VirtuaOptions): Source {
  return {
    count: options.count,
    getText: options.getText,
    container: options.container,
    scrollElement: options.scrollElement,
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

type Schedule = (callback: () => void) => () => void

function onNextFrame(callback: () => void) {
  const frame = requestAnimationFrame(callback)
  return () => cancelAnimationFrame(frame)
}

export function bindLayer(
  source: Source,
  publish: (layer: TextLayer | null) => void,
  afterUpdate: Schedule = onNextFrame,
) {
  let handle: Handle | undefined
  let follower: RowFollower | undefined
  let previous: ReturnType<typeof read> | undefined
  let frame = 0
  let cancelEdit: (() => void) | undefined

  // Rows dropped and added together keep the count, so nothing calls sync.
  // This waits until the app and the virtualizer have both taken the new rows.
  function handleEdit() {
    cancelEdit ??= afterUpdate(() => {
      cancelEdit = undefined
      const next = read()
      if (next.count === previous?.count) refresh(next.count)
      else sync(next)
    })
  }

  function refresh(count: number) {
    cancelEdit?.()
    cancelEdit = undefined
    if (!handle) return
    if (count === handle.layer.count) follower?.follow()
    if (handle.refresh) handle.refresh(count)
    else if (count !== handle.layer.count) handle.layer.setCount(count)
  }

  function trackRows(count: number) {
    try {
      // Vue, Svelte, Solid and Angular call sync again only when a row read here changes.
      if (count !== handle?.layer.count)
        for (let i = 0; i < count && i < 50; i++) source.getText(i)
      return !!follower?.changedSamples(count).length
    } catch {
      return false
    }
  }

  function read() {
    const count = source.count()
    return {
      count,
      hasNewRows: trackRows(count),
      container: source.container(),
      scrollElement: source.scrollElement(),
    }
  }

  function sync(next: ReturnType<typeof read>) {
    if (
      handle &&
      (next.container !== handle.layer.element.parentNode ||
        next.scrollElement !== previous?.scrollElement)
    ) {
      handle.destroy()
      handle = follower = undefined
      publish(null)
    }
    const { count } = next
    if (handle && count === previous?.count) {
      const isInStep = handle.layer.count === count
      if (isInStep && next.hasNewRows) handleEdit()
      else {
        if (isInStep) follower?.follow()
        handle.follow?.()
      }
      return
    }
    previous = next
    if (!handle) {
      handle = source.mount()
      if (handle) {
        // Solid can assign plain DOM refs between the tracked read and mount.
        previous = read()
        if (frame) cancelAnimationFrame(frame)
        frame = 0
        follower = followRows(handle.layer, handleEdit, source.count)
        publish(handle.layer)
      } else if (!frame) {
        // Virtualizers can fill their scroll element a frame after mount.
        frame = requestAnimationFrame(() => {
          frame = 0
          sync(read())
        })
      }
      return
    }
    // A middle edit can update the layer count before the virtualizer measures the new rows.
    refresh(count)
  }

  function destroy() {
    if (frame) cancelAnimationFrame(frame)
    cancelEdit?.()
    handle?.destroy()
    publish(null)
  }

  return { read, sync, destroy }
}
