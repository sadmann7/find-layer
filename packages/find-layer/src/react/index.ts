import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react"
import {
  createTextLayer,
  type RowText,
  type TextLayer,
  type TextLayerOptions,
} from "../core/text-layer"
import {
  createTanstackTextLayer,
  type TanstackTextLayerOptions,
  type TanstackVirtualizer,
} from "../adapters/tanstack-virtual"
import {
  createVirtuaTextLayer,
  type VirtuaHandle,
  type VirtuaTextLayerOptions,
} from "../adapters/virtua"
import {
  createReactWindowTextLayer,
  type ReactWindowListApi,
  type ReactWindowTextLayerOptions,
} from "../adapters/react-window"

const useIsomorphicLayoutEffect =
  typeof document === "undefined" ? useEffect : useLayoutEffect

interface Handle {
  layer: TextLayer
  refresh?(count?: number): void
  destroy(): void
}

interface Target {
  container: HTMLElement
  scrollElement: Element | Window
  create(getText: (index: number) => RowText): Handle
}

function useLayer(
  count: number,
  getText: (index: number) => RowText,
  target: () => Target | undefined,
): TextLayer | null {
  const [handle, setHandle] = useState<Handle | null>(null)
  const textRef = useRef(getText)
  const attached = useRef<{
    handle: Handle
    scrollElement: Element | Window
  } | null>(null)
  const recheck = useRef<(() => void) | undefined>(undefined)
  // A layout effect, so the layer reads the new rows when a virtualizer's
  // ResizeObserver reports the new count before passive effects run.
  useIsomorphicLayoutEffect(() => {
    textRef.current = getText
  })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 32
    function attach() {
      clearTimeout(timer)
      const next = target()
      const current = attached.current
      if (current) {
        if (
          next &&
          current.handle.layer.element.parentNode === next.container &&
          current.scrollElement === next.scrollElement
        )
          return
        current.handle.destroy()
        attached.current = null
        setHandle(null)
      }
      if (!next) {
        // A child can fill an object ref without rendering its owner or changing the DOM.
        timer = setTimeout(attach, delay)
        delay = Math.min(1000, delay * 2)
        return
      }
      const handle = next.create((i) => textRef.current(i))
      attached.current = { handle, scrollElement: next.scrollElement }
      setHandle(handle)
    }
    recheck.current = attach
    attach()
    return () => {
      clearTimeout(timer)
      recheck.current = undefined
    }
  })
  useEffect(() => {
    const current = attached.current
    const container = handle?.layer.element.parentElement
    if (!current || current.handle !== handle || !container) return
    // A child can replace a ref without rendering the hook's owner.
    const { scrollElement } = current
    const observer = new MutationObserver(() => {
      if (
        !container.isConnected ||
        ("isConnected" in scrollElement && !scrollElement.isConnected)
      )
        recheck.current?.()
    })
    function observeParents(node: Node) {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        observer.observe(parent, { childList: true })
        if ("host" in parent && parent.nodeType === 11)
          observeParents((parent as ShadowRoot).host)
      }
    }
    observeParents(container)
    if ("parentNode" in scrollElement && !scrollElement.contains(container))
      observeParents(scrollElement)
    return () => observer.disconnect()
  }, [handle])
  useEffect(
    () => () => {
      attached.current?.handle.destroy()
      attached.current = null
      setHandle(null)
    },
    [],
  )
  useEffect(() => {
    if (
      !handle ||
      handle !== attached.current?.handle ||
      handle.layer.count === count
    )
      return
    if (handle.refresh) handle.refresh(count)
    else handle.layer.setCount(count)
  }, [handle, count])
  return handle?.layer ?? null
}

interface Refs {
  containerRef: RefObject<HTMLElement | null>
}

export interface UseTextLayerOptions
  extends Omit<TextLayerOptions, "container" | "scrollElement">, Refs {
  /** The scrolling element, or `"window"`. */
  scrollRef: RefObject<HTMLElement | null> | "window"
}

/** Creates a text layer on mount and keeps its count in step. */
export function useTextLayer(options: UseTextLayerOptions): TextLayer | null {
  return useLayer(options.count, options.getText, () => {
    const container = options.containerRef.current
    const scrollElement =
      options.scrollRef === "window" ? window : options.scrollRef.current
    if (!container || !scrollElement) return undefined
    return {
      container,
      scrollElement,
      create(getText) {
        const layer = createTextLayer({
          ...options,
          getText,
          container,
          scrollElement,
        })
        return { layer, destroy: () => layer.destroy() }
      },
    }
  })
}

export interface UseTanstackTextLayerOptions
  extends Omit<TanstackTextLayerOptions, "container">, Refs {}

/** A text layer fed by a TanStack Virtual virtualizer from `useVirtualizer`. */
export function useTanstackTextLayer(
  virtualizer: TanstackVirtualizer,
  options: UseTanstackTextLayerOptions,
): TextLayer | null {
  return useLayer(virtualizer.options.count, options.getText, () => {
    const container = options.containerRef.current
    const scrollElement = options.scrollElement ?? virtualizer.scrollElement
    if (!container || !scrollElement) return undefined
    return {
      container,
      scrollElement,
      create: (getText) =>
        createTanstackTextLayer(virtualizer, {
          ...options,
          getText,
          container,
        }),
    }
  })
}

export interface UseVirtuaTextLayerOptions
  extends Omit<VirtuaTextLayerOptions, "container" | "scrollElement">, Refs {
  handleRef: RefObject<VirtuaHandle | null>
  scrollRef: RefObject<HTMLElement | null>
}

/** A text layer fed by virtua's `Virtualizer`; call `layer.measure()` from its `onResize`. */
export function useVirtuaTextLayer(
  options: UseVirtuaTextLayerOptions,
): TextLayer | null {
  return useLayer(options.count, options.getText, () => {
    const handle = options.handleRef.current
    const container = options.containerRef.current
    const scrollElement = options.scrollRef.current
    if (!handle || !container || !scrollElement) return undefined
    return {
      container,
      scrollElement,
      create: (getText) =>
        createVirtuaTextLayer(handle, {
          ...options,
          getText,
          container,
          scrollElement,
        }),
    }
  })
}

export interface UseReactWindowTextLayerOptions extends ReactWindowTextLayerOptions {
  listRef: RefObject<ReactWindowListApi | null>
}

/** A text layer fed by react-window 2's `List`. */
export function useReactWindowTextLayer(
  options: UseReactWindowTextLayerOptions,
): TextLayer | null {
  return useLayer(options.count, options.getText, () => {
    const list = options.listRef.current
    if (!list?.element) return undefined
    return {
      container: list.element,
      scrollElement: list.element,
      create: (getText) =>
        createReactWindowTextLayer(list, { ...options, getText }),
    }
  })
}
