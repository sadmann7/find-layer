import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react"
import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { supportsUntilFound } from "../core/support"
import { createTextLayer } from "../adapters/layer"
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
import { boundRows, followRows, type RowFollower } from "../adapters/edits"

const useIsomorphicLayoutEffect =
  typeof document === "undefined" ? useEffect : useLayoutEffect

// Firefox last looks for a text link's words right after the page's load event,
// and passive effects often run later than that.
function canMissTextLink() {
  return (
    supportsUntilFound() &&
    !navigator.vendor &&
    document.readyState !== "complete"
  )
}

interface Handle {
  layer: TextLayer
  refresh?(count?: number): void
  follow?(): void
  destroy(): void
}

type RowOptions = Pick<TextLayerOptions, "getText" | "getRowClass" | "getRowId">

interface Target {
  container: HTMLElement
  scrollElement: Element | Window
  create(rows: RowOptions): Handle
}

function useLayer<T extends RowOptions>(
  count: number,
  rows: T,
  target: (
    latest: RefObject<T>,
    countRef: RefObject<number>,
  ) => Target | undefined,
): TextLayer | null {
  const [handle, setHandle] = useState<Handle | null>(null)
  const rowsRef = useRef(rows)
  const countRef = useRef(count)
  const attached = useRef<{
    handle: Handle
    follower: RowFollower
    scrollElement: Element | Window
    isEdited: boolean
    isEarly: boolean
  } | null>(null)
  const recheck = useRef<(() => void) | undefined>(undefined)
  // A layout effect, so the layer reads the new rows when a virtualizer's
  // ResizeObserver reports the new count before passive effects run.
  useIsomorphicLayoutEffect(() => {
    rowsRef.current = rows
    countRef.current = count
  })
  function attach() {
    const next = target(rowsRef, countRef)
    const current = attached.current
    if (current) {
      if (
        next &&
        current.handle.layer.element.parentNode === next.container &&
        current.scrollElement === next.scrollElement
      )
        return true
      current.handle.destroy()
      attached.current = null
      setHandle(null)
    }
    if (!next) return false
    const { getRowClass, getRowId } = rowsRef.current
    const handle = next.create({
      getText: (i) => rowsRef.current.getText(i),
      getRowClass:
        getRowClass && ((i) => rowsRef.current.getRowClass?.(i) ?? ""),
      getRowId: getRowId && ((i) => rowsRef.current.getRowId?.(i) ?? ""),
    })
    const created = {
      handle,
      follower: followRows(
        handle.layer,
        () => (created.isEdited = true),
        () => countRef.current,
        () => {
          // TanStack's refresh can apply a count React hasn't committed.
          if (!handle.follow) handle.refresh?.()
        },
      ),
      scrollElement: next.scrollElement,
      isEdited: false,
      isEarly: false,
    }
    attached.current = created
    setHandle(handle)
    return true
  }
  useIsomorphicLayoutEffect(() => {
    if (attached.current || !canMissTextLink()) return
    let isCurrent = true
    // Every layout effect runs first, since getText can read a ref one fills.
    queueMicrotask(() => {
      if (!isCurrent || attached.current) return
      const container = target(rowsRef, countRef)?.container
      const last = container?.lastChild
      try {
        if (attach()) attached.current!.isEarly = true
      } catch {
        // A passive effect can still fill the rows, and the hook's own then
        // tries again.
        while (container && container.lastChild !== last)
          container.lastChild!.remove()
      }
    })
    return () => {
      isCurrent = false
    }
  })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 32
    function retry() {
      clearTimeout(timer)
      if (attach()) return
      // A child can fill an object ref without rendering its owner or changing the DOM.
      timer = setTimeout(retry, delay)
      delay = Math.min(1000, delay * 2)
    }
    recheck.current = retry
    retry()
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
  // On every render, since rows can change behind an unchanged count.
  useEffect(() => {
    const current = attached.current
    if (!current) return
    const { handle, follower, isEdited, isEarly } = current
    // Passive effects can fill the row positions an early layer guessed.
    if (isEarly && handle.layer.count === count) handle.layer.measure()
    current.isEarly = false
    if (handle.layer.count === count && !follower.follow() && !isEdited)
      return handle.follow?.()
    current.isEdited = false
    if (handle.refresh) handle.refresh(count)
    else handle.layer.setCount(count)
  })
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
  const applied = useRef(options)
  const layer = useLayer(options.count, options, (latest) => {
    const container = options.containerRef.current
    const scrollElement =
      options.scrollRef === "window" ? window : options.scrollRef.current
    if (!container || !scrollElement) return undefined
    // A resize can still measure removed rows before the count effect runs.
    const sizes = (i: number) =>
      i < latest.current.count ? latest.current : applied.current
    return {
      container,
      scrollElement,
      create(rows) {
        const { getRowStart, getRowSize } = options
        const rowCount = () =>
          Math.max(latest.current.count, applied.current.count)
        const layer = createTextLayer({
          ...options,
          ...rows,
          ...boundRows(
            rowCount,
            getRowStart && ((i) => (sizes(i).getRowStart ?? getRowStart)(i)),
            getRowSize && ((i) => (sizes(i).getRowSize ?? getRowSize)(i)),
            options.rowHeight,
          ),
          container,
          scrollElement,
        })
        return { layer, destroy: () => layer.destroy() }
      },
    }
  })
  useEffect(() => {
    applied.current = options
  })
  return layer
}

export interface UseTanstackTextLayerOptions
  extends Omit<TanstackTextLayerOptions, "container">, Refs {}

/** A text layer fed by a TanStack Virtual virtualizer from `useVirtualizer`. */
export function useTanstackTextLayer(
  virtualizer: TanstackVirtualizer,
  options: UseTanstackTextLayerOptions,
): TextLayer | null {
  const { count } = virtualizer.options
  const renderedCount = useRef(count)
  // oxlint-disable-next-line react/refs -- Renders that don't commit count too.
  renderedCount.current = count
  return useLayer(count, options, (_, countRef) => {
    // A memoized component can miss the render that changed the count.
    function isCommitted() {
      const { count } = virtualizer.options
      return count === countRef.current || count !== renderedCount.current
    }
    const container = options.containerRef.current
    const scrollElement = options.scrollElement ?? virtualizer.scrollElement
    if (!container || !scrollElement || !isCommitted()) return undefined
    return {
      container,
      scrollElement,
      create(rows) {
        const handle = createTanstackTextLayer(virtualizer, {
          ...options,
          ...rows,
          container,
        })
        const { refresh } = handle
        handle.refresh = () => {
          if (isCommitted()) refresh()
        }
        return { ...handle, follow: handle.refresh }
      },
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
  return useLayer(options.count, options, () => {
    const handle = options.handleRef.current
    const container = options.containerRef.current
    const scrollElement = options.scrollRef.current
    if (!handle || !container || !scrollElement) return undefined
    return {
      container,
      scrollElement,
      create: (rows) =>
        createVirtuaTextLayer(handle, {
          ...options,
          ...rows,
          container,
          scrollElement,
        }),
    }
  })
}

export interface UseReactWindowTextLayerOptions extends Omit<
  ReactWindowTextLayerOptions,
  "rowHeight"
> {
  listRef: RefObject<ReactWindowListApi | null>
  /** The `rowHeight` given to `List`: a number, a function of the index, or the value from `useDynamicRowHeight`. */
  rowHeight:
    | ReactWindowTextLayerOptions["rowHeight"]
    | {
        getRowHeight(index: number): number | undefined
        getAverageRowHeight(): number
        setRowHeight(index: number, size: number): void
      }
}

/** A text layer fed by react-window 2's `List`. */
export function useReactWindowTextLayer(
  options: UseReactWindowTextLayerOptions,
): TextLayer | null {
  const { rowHeight } = options
  const layer = useLayer(options.count, options, (latest) => {
    const list = options.listRef.current
    if (!list?.element) return undefined
    return {
      container: list.element,
      scrollElement: list.element,
      create: (rows) =>
        createReactWindowTextLayer(list, {
          ...options,
          ...rows,
          setRowSize:
            options.setRowSize ??
            (typeof rowHeight === "object"
              ? rowHeight.setRowHeight
              : undefined),
          rowHeight:
            typeof rowHeight === "number"
              ? rowHeight
              : (i) => {
                  const { count, rowHeight: height } = latest.current
                  if (i >= count) return 0
                  if (typeof height === "number") return height
                  if (typeof height === "function") return height(i)
                  return height.getRowHeight(i) ?? height.getAverageRowHeight()
                },
        }),
    }
  })
  useIsomorphicLayoutEffect(() => {
    if (typeof rowHeight === "object") layer?.measure()
  }, [layer, rowHeight])
  return layer
}
