import type { TextLayer } from "../core/text-layer"

export function onEdit(layer: TextLayer, notify: () => void) {
  for (const name of ["insert", "remove"] as const) {
    const edit = layer[name]
    layer[name] = (index, count) => {
      edit(index, count)
      notify()
    }
  }
}

type RowGetter = (index: number) => number

// An insert can leave the layer with more rows than the app until its count applies.
export function boundRows(
  count: () => number,
  getRowStart: RowGetter | undefined,
  getRowSize: RowGetter | undefined,
) {
  return {
    getRowStart:
      getRowStart &&
      ((i: number) => {
        const last = count() - 1
        if (i <= last) return getRowStart(i)
        return last < 0 ? 0 : getRowStart(last) + (getRowSize?.(last) ?? 0)
      }),
    getRowSize:
      getRowSize && ((i: number) => (i < count() ? getRowSize(i) : 0)),
  }
}
