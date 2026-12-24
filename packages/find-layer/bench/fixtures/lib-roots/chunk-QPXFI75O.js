// src/core/scale.ts
function scaleOf(el, side = "height") {
  const rect = el.getBoundingClientRect();
  const x = rect.width / el.offsetWidth || 1;
  const y = rect.height / el.offsetHeight || 1;
  const [size, scale] = side === "width" ? [el.offsetWidth, x] : [el.offsetHeight, y];
  if (el.offsetWidth && el.offsetHeight && (x > y * 2 || y > x * 2)) return 1;
  return Math.abs(scale - 1) * size >= 1 ? scale : 1;
}
function scrollerScale(layer, scroller) {
  return scroller && scaleOf(layer) !== 1 ? scaleOf(scroller) : 1;
}
function viewportOf(container, layer, scroller, win) {
  if (scroller === container)
    return { top: scroller.scrollTop, height: scroller.clientHeight, scale: 1 };
  const own = scaleOf(layer);
  const outer = scrollerScale(layer, scroller);
  const top = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop * outer : 0;
  const height = scroller ? scroller.clientHeight * outer : win.innerHeight;
  return {
    top: (top - container.getBoundingClientRect().top) / own,
    height: height / own,
    scale: own / outer
  };
}
function viewEdgesOf(scroller, win) {
  if (!scroller) return [0, win.innerHeight];
  const scale = scaleOf(scroller);
  const top = scroller.getBoundingClientRect().top + scroller.clientTop * scale;
  return [top, top + scroller.clientHeight * scale];
}

export {
  scaleOf,
  scrollerScale,
  viewportOf,
  viewEdgesOf
};
