// The Ant Design recipe as the docs print it, in src/docs/antd-table.tsx.
import { useEffect } from "react"
import { render, useRows, t } from "../react"
import { Orders, type Order } from "../docs/antd-table"
t.cells = (r: Order) => [r.id, r.customer, r.note, r.tag]
function App() {
  const rows = useRows()
  useEffect(() => { t.idOf = "data-row-key"; t.rowSel = ".ant-table-row" }, [])
  return <div data-root style={{ width: 900 }}><Orders rows={rows as Order[]} /></div>
}
export const mount = (el: HTMLElement) => render(el, <App />)
