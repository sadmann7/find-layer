const dots = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#14b8a6",
  "#64748b",
  "#ec4899",
]

export function dot(index) {
  return dots[index % dots.length]
}

export function layerOptions(options, container) {
  return {
    container,
    getText: (i) => options.getText(i),
    columns: options.columns,
    onReveal: options.onReveal,
    scrollToRow: options.scrollToRow,
    split: options.split,
    rowHeight: options.measured ? undefined : options.ROW,
  }
}

export function mountListApp(host, start) {
  return new Promise((resolve) => {
    const destroy = start((layer, setCount) => {
      resolve({ scroller: host, layer, setCount, destroy: () => destroy() })
    })
  })
}
