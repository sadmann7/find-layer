// CSS zoom and transforms change an element's rect but not its layout size.
export function scaleOf(
  el: HTMLElement,
  side: "width" | "height" = "height",
): number {
  const size = side === "width" ? el.offsetWidth : el.offsetHeight
  const drawn = el.getBoundingClientRect()[side]
  return size && drawn && Math.abs(drawn - size) >= 1 ? drawn / size : 1
}

// The part of the container in view, in the container's own pixels. The layer
// is as tall as the list, so its scale holds over long distances.
export function viewportOf(
  container: HTMLElement,
  layer: HTMLElement,
  scroller: HTMLElement | undefined,
  win: Window,
): { top: number; height: number; scale: number } {
  if (scroller === container)
    return { top: scroller.scrollTop, height: scroller.clientHeight, scale: 1 }
  const own = scaleOf(layer)
  const outer = scroller ? scaleOf(scroller) : 1
  const top = scroller
    ? scroller.getBoundingClientRect().top + scroller.clientTop * outer
    : 0
  const height = scroller ? scroller.clientHeight * outer : win.innerHeight
  return {
    top: (top - container.getBoundingClientRect().top) / own,
    height: height / own,
    scale: own / outer,
  }
}

// The scroller's visible top and bottom, in window pixels.
export function viewEdgesOf(
  scroller: HTMLElement | undefined,
  win: Window,
): [number, number] {
  if (!scroller) return [0, win.innerHeight]
  const scale = scaleOf(scroller)
  const top = scroller.getBoundingClientRect().top + scroller.clientTop * scale
  return [top, top + scroller.clientHeight * scale]
}
