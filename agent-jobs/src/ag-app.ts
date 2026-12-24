import { createTextLayer } from "find-layer"
import { look, cells, cols, follow, has, labelOf, mode, on, store, subscribe, t } from "./ctx"
export function mountAg(el: HTMLElement, ag: any) {
  ag.ModuleRegistry.registerModules([ag.AllCommunityModule])
  const pin = has("pin"), vary = has("var")
  const theme = ag.themeQuartz.withParams(has("dark") ? { backgroundColor: "#141414", foregroundColor: "#e8e8e8", browserColorScheme: "dark" } : {})
  const api = ag.createGrid(el, {
    theme, enableRtl: has("rtl"), domLayout: has("win") ? "autoHeight" : "normal",
    columnDefs: cols.map((c, i) => ({
      field: c.key, headerName: c.label, width: c.width, pinned: pin && !i ? (has("rtl") ? "right" : "left") : undefined, type: c.right ? "rightAligned" : undefined, sortable: true, editable: c.key === "customer",
      valueGetter: (p: any) => p.data && labelOf(p.data, c.key),
      cellClass: c.key === "status" ? (p: any) => "st-" + p.data.status : undefined,
      ...(mode === "layer" ? { cellRenderer: () => "" } : mode === "ghost" ? { cellRenderer: (p: any) => { const s = document.createElement("span"); s.inert = true; s.textContent = p.value; return s } } : mode === "ghost2" ? { cellRenderer: (p: any) => { const s = document.createElement("span"); s.inert = true; s.className = "g"; s.dataset.t = p.value; return s } } : {}),
    })),
    enableCellTextSelection: has("select"), rowData: store.rows, getRowId: (p: any) => p.data.id, animateRows: false, ...(vary ? { getRowHeight: (p: any) => 40 + (Number(p.data.id.slice(4)) % 3) * 16 } : { rowHeight: 42 }),
  })
  subscribe(() => api.setGridOption("rowData", store.rows))
  t.rowSel = ".ag-center-cols-container .ag-row, .ag-grid-scrolling-cells .ag-row, .ag-row"; t.idOf = "row-id"; t.scrollTo = (i: number) => api.ensureIndexVisible(i, "middle"); t.api = api
  if (!on) return
  // glue:start
  return new Promise<void>((done) => setTimeout(() => {
    // The grid only estimates heights of rows it hasn't drawn, so set them all once.
    if (vary && has("exact")) { api.forEachNode((n: any) => n.setRowHeight(40 + (Number(n.data.id.slice(4)) % 3) * 16)); api.onRowHeightChanged() }
    const make = (box: HTMLElement | null, from: number, to: number) => {
      if (!box) return
      const shown = api.getAllDisplayedColumns().slice(from, to)
      const row = (i: number) => api.getDisplayedRowAtIndex(i)
      const base = shown[0].getLeft() ?? 0
      const layer = createTextLayer({
        container: box, scrollElement: el.querySelector<HTMLElement>(".ag-body-viewport, .ag-grid-viewport")!, count: api.getDisplayedRowCount(),
        ...(vary ? { getRowStart: (i: number) => row(i).rowTop, getRowSize: (i: number) => row(i).rowHeight } : { rowHeight: 42 }),
        getText: (i) => { const all = cells(row(i).data); return shown.length === 1 ? all[from] : all.slice(from, to) },
        columns: shown.length === 1 ? undefined : shown.map((c: any) => c.getLeft() - base), cellPadding: 16, ariaHidden: true, ...look(),
      })
      t.layers.push(layer)
      api.addEventListener("modelUpdated", () => follow(layer))
      api.addEventListener("cellValueChanged", (e: any) => layer.update(e.rowIndex))
      api.addEventListener("displayedColumnsChanged", () => layer.setColumns(shown.map((c: any) => c.getLeft() - base)))
    }
    const split = pin && !!el.querySelector(".ag-pinned-left-cols-container")
    if (split) make(el.querySelector(".ag-pinned-left-cols-container"), 0, 1)
    make(el.querySelector(".ag-center-cols-container") ?? el.querySelector(".ag-grid-scrolling-container"), split ? 1 : 0, cols.length)
    done()
  }, 300))
  // glue:end
}
