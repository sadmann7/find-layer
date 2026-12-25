import { useEffect, useRef, useState } from "react"
import { Table, type TableColumnsType, type TableRef } from "antd"
import { appText } from "find-layer/app-text"
import { useTextLayer } from "find-layer/react"

export interface Order {
  id: string
  customer: string
  note: string
  tag: string
}

const columns: TableColumnsType<Order> = [
  { dataIndex: "id", title: "ID", width: 150 },
  { dataIndex: "customer", title: "Customer", width: 300 },
  { dataIndex: "note", title: "Note", width: 700 },
  { dataIndex: "tag", title: "Tag", width: 300 },
]
const width = 1450
const rowHeight = 55

export function Orders({ rows }: { rows: Order[] }) {
  const tableRef = useRef<TableRef>(null)
  const scrollRef = useRef<HTMLElement>(null)
  const containerRef = useRef<HTMLElement>(null)
  const [, setIsReady] = useState(false)
  const hasRows = rows.length > 0

  useEffect(() => {
    const table = tableRef.current
    const holder = table?.nativeElement.querySelector<HTMLElement>(
      ".ant-table-tbody-virtual-holder",
    )
    const inner = holder?.querySelector<HTMLElement>(
      ".ant-table-tbody-virtual-holder-inner",
    )
    if (!table || !holder || !inner?.parentElement) return

    const side = document.createElement("div")
    side.style.cssText =
      "position: absolute; inset: 0; overflow: auto hidden; scrollbar-width: none; pointer-events: none"
    const track = document.createElement("div")
    track.style.cssText = `position: relative; width: ${width}px; height: 100%`
    side.append(track)
    inner.parentElement.append(side)

    const tableLeft = () => -parseFloat(inner.style.marginLeft) || 0
    const onTableScroll = () => {
      side.scrollLeft = tableLeft()
    }
    const onFindScroll = () => {
      if (Math.abs(side.scrollLeft - tableLeft()) <= 1) return
      const left = { left: side.scrollLeft }
      table.scrollTo(left as Parameters<TableRef["scrollTo"]>[0])
    }
    const observer = new MutationObserver(onTableScroll)
    observer.observe(inner, { attributes: true, attributeFilter: ["style"] })
    side.addEventListener("scroll", onFindScroll)
    onTableScroll()

    scrollRef.current = holder
    containerRef.current = track
    setIsReady(true)
    return () => {
      observer.disconnect()
      side.remove()
    }
  }, [hasRows])

  useTextLayer({
    scrollRef,
    containerRef,
    count: rows.length,
    rowHeight,
    getText: (i) => [rows[i].id, rows[i].customer, rows[i].note, rows[i].tag],
    visibleText: appText({ cells: ".ant-table-cell" }),
    groupSize: 1,
    onReveal: ({ row, groupStart }) =>
      tableRef.current?.scrollTo({ index: row ?? groupStart }),
  })

  return (
    <Table
      ref={tableRef}
      virtual
      rowKey="id"
      columns={columns}
      dataSource={rows}
      pagination={false}
      scroll={{ x: width, y: 420 }}
    />
  )
}
