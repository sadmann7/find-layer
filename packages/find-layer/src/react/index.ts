import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { createTextLayer, type RowText, type TextLayer, type TextLayerOptions } from "../core/text-layer"
import { createTanstackTextLayer, type TanstackTextLayerOptions, type TanstackVirtualizer } from "../adapters/tanstack-virtual"
import { createVirtuaTextLayer, type VirtuaHandle, type VirtuaTextLayerOptions } from "../adapters/virtua"
import { createReactWindowTextLayer, type ReactWindowListApi, type ReactWindowTextLayerOptions } from "../adapters/react-window"

const useIsomorphicLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect

interface Handle {
  layer: TextLayer
  refresh?(count?: number): void
  destroy(): void
}

// The layer is built once per mount; later renders only pass the new count
// and the latest getText, because rebuilding would drop the find bar's place.
function useLayer(count: number, getText: (index: number) => RowText, create: (getText: (index: number) => RowText) => Handle | undefined): TextLayer | null {
  const [handle, setHandle] = useState<Handle | null>(null)
  const textRef = useRef(getText)
  const handleRef = useRef<Handle | null>(null)
  // A layout effect, so the layer reads the new rows when a virtualizer's
  // ResizeObserver reports the new count before passive effects run.
  useIsomorphicLayoutEffect(() => {
    textRef.current = getText
  })
  useEffect(() => {
    if (handleRef.current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 32
    function attach() {
      const next = create((i) => textRef.current(i))
      if (!next) {
        // A child can fill an object ref without rendering its owner or changing the DOM.
        timer = setTimeout(attach, delay)
        delay = Math.min(1000, delay * 2)
        return
      }
      handleRef.current = next
      setHandle(next)
    }
    attach()
    return () => clearTimeout(timer)
  })
  useEffect(() => () => {
    handleRef.current?.destroy()
    handleRef.current = null
    setHandle(null)
  }, [])
  useEffect(() => {
    if (!handle || handle.layer.count === count) return
    if (handle.refresh) handle.refresh(count)
    else handle.layer.setCount(count)
  }, [handle, count])
  return handle?.layer ?? null
}

type Refs = { containerRef: RefObject<HTMLElement | null> }

export interface UseTextLayerOptions extends Omit<TextLayerOptions, "container" | "scrollElement">, Refs {
  /** The scrolling element, or `"window"`. */
  scrollRef: RefObject<HTMLElement | null> | "window"
}

/** Creates a text layer on mount and keeps its count in step. */
export function useTextLayer(options: UseTextLayerOptions): TextLayer | null {
  return useLayer(options.count, options.getText, (getText) => {
    const container = options.containerRef.current
    const scrollElement = options.scrollRef === "window" ? window : options.scrollRef.current
    if (!container || !scrollElement) return undefined
    const layer = createTextLayer({ ...options, getText, container, scrollElement })
    return { layer, destroy: () => layer.destroy() }
  })
}

export interface UseTanstackTextLayerOptions extends Omit<TanstackTextLayerOptions, "container">, Refs {}

/** A text layer fed by a TanStack Virtual virtualizer from `useVirtualizer`. */
export function useTanstackTextLayer(virtualizer: TanstackVirtualizer, options: UseTanstackTextLayerOptions): TextLayer | null {
  return useLayer(virtualizer.options.count, options.getText, (getText) => {
    const container = options.containerRef.current
    if (!container) return undefined
    return createTanstackTextLayer(virtualizer, { ...options, getText, container })
  })
}

export interface UseVirtuaTextLayerOptions extends Omit<VirtuaTextLayerOptions, "container" | "scrollElement">, Refs {
  handleRef: RefObject<VirtuaHandle | null>
  scrollRef: RefObject<HTMLElement | null>
}

/** A text layer fed by virtua's `Virtualizer`; call `layer.measure()` from its `onResize`. */
export function useVirtuaTextLayer(options: UseVirtuaTextLayerOptions): TextLayer | null {
  return useLayer(options.count, options.getText, (getText) => {
    const handle = options.handleRef.current
    const container = options.containerRef.current
    const scrollElement = options.scrollRef.current
    if (!handle || !container || !scrollElement) return undefined
    return createVirtuaTextLayer(handle, { ...options, getText, container, scrollElement })
  })
}

export interface UseReactWindowTextLayerOptions extends ReactWindowTextLayerOptions {
  listRef: RefObject<ReactWindowListApi | null>
}

/** A text layer fed by react-window 2's `List`. */
export function useReactWindowTextLayer(options: UseReactWindowTextLayerOptions): TextLayer | null {
  return useLayer(options.count, options.getText, (getText) => {
    const list = options.listRef.current
    if (!list?.element) return undefined
    return createReactWindowTextLayer(list, { ...options, getText })
  })
}
