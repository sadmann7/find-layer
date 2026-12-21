// CSS zoom and transforms change an element's rect but not its layout size.
// Sides scaled more than twofold apart mean a rotation, which isn't a scale.
export function scaleOf(
  el: HTMLElement,
  side: "width" | "height" = "height",
): number {
  const rect = el.getBoundingClientRect()
  const x = rect.width / el.offsetWidth || 1
  const y = rect.height / el.offsetHeight || 1
  const [size, scale] =
    side === "width" ? [el.offsetWidth, x] : [el.offsetHeight, y]
  if (el.offsetWidth && el.offsetHeight && (x > y * 2 || y > x * 2)) return 1
  return Math.abs(scale - 1) * size >= 1 ? scale : 1
}

// The layer is as tall as the list, so it shows a slight tilt that the
// scroller's own sides would pass off as a scale.
export function scrollerScale(
  layer: HTMLElement,
  scroller: HTMLElement | undefined,
): number {
  return scroller && scaleOf(layer) !== 1 ? scaleOf(scroller) : 1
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
  const outer = scrollerScale(layer, scroller)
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
