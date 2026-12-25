// AG Grid or tablecn's data grid under a layer. ?grid=ag|ag-text|tablecn,
// &mode=none|layer|app and &mouse=1.
import { useLayoutEffect } from "react"
import { createRoot } from "react-dom/client"
import { createTextLayer } from "../../src/core/index.ts"
import { appText } from "../../src/app-text/index.ts"
import { mouseSelection } from "../../src/mouse-selection/index.ts"
// @ts-ignore: built with a path to an installed copy.
import { AgGridReact } from "ag-grid-react"
// @ts-ignore: built with a path to an installed copy.
import { AllCommunityModule, ModuleRegistry } from "ag-grid-community"
// @ts-ignore: built with a path to a tablecn checkout.
import { DataGrid } from "@/registry/bases/radix/components/data-grid/data-grid"
// @ts-ignore: built with a path to a tablecn checkout.
import { useDataGrid } from "@/registry/bases/radix/hooks/use-data-grid"

const params = new URLSearchParams(location.search)
const kind = params.get("grid")!
const mode = params.get("mode") ?? "none"
const COUNT = 1000
const WIDTHS = [110, 120, 200, 120]
const fields = ["id", "customer", "note", "amount"]
const data = Array.from({ length: COUNT }, (_, i) => ({
  id: `ID-${i}`,
  customer: `Acme${i} Corp`,
  note: `Note about ${i}`,
  amount: `$${i}.00`,
}))
const host = document.getElementById("scroller")!
const getText = (i: number) => Object.values(data[i])

function attach(container: HTMLElement, scrollElement: HTMLElement, h: number) {
  if (mode === "none") return
  const layer = createTextLayer({
    container,
    scrollElement,
    count: COUNT,
    rowHeight: h,
    getText,
    columns: WIDTHS.map((w) => w + "px").join(" "),
    cellPadding: 10,
    ...(mode === "app" ? { visibleText: appText() } : {}),
    ...(params.has("mouse") ? { selectable: mouseSelection } : {}),
    ...(params.has("off")
      ? { selectable: false as unknown as undefined }
      : {}),
  })
  if (mode === "layer") document.body.classList.add("empty-cells")
  return layer
}

if (kind === "tablecn") {
  const columns = fields.map((accessorKey, i) => ({
    accessorKey,
    header: accessorKey,
    size: WIDTHS[i],
  }))
  const App = () => {
    const grid = useDataGrid({
      data,
      columns,
      getRowId: (r: { id: string }) => r.id,
    })
    useLayoutEffect(() => {
      const view = grid.dataGridRef.current as HTMLElement
      const container = view.querySelector<HTMLElement>(
        "[data-slot=data-grid-body]",
      )!
      const layer = attach(container, view, container.offsetHeight / COUNT)
      Object.assign(window, { ready: true, table: grid.table })
      return () => layer?.destroy()
    }, [grid.table])
    return <DataGrid {...grid} height={400} />
  }
  createRoot(host).render(<App />)
} else {
  ModuleRegistry.registerModules([AllCommunityModule])
  createRoot(host).render(
    <AgGridReact
      rowData={data}
      rowHeight={30}
      enableCellTextSelection={kind === "ag-text"}
      ensureDomOrder={kind === "ag-text"}
      columnDefs={fields.map((field, i) => ({
        field,
        width: WIDTHS[i],
        editable: true,
      }))}
      onFirstDataRendered={({ api }: { api: unknown }) => {
        attach(
          host.querySelector(".ag-grid-scrolling-container")!,
          host.querySelector(".ag-grid-viewport")!,
          30,
        )
        Object.assign(window, { ready: true, gridApi: api })
      }}
    />,
  )
}
