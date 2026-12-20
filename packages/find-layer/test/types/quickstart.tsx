import { useEffect, useRef, useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"

interface Order {
  id: string
  customer: string
  note: string
}

const COLUMNS = "130px 110px minmax(0, 1fr)"
const ROW_HEIGHT = 28

export function Orders({ load }: { load: () => Promise<Order[]> }) {
  const [rows, setRows] = useState<Order[]>([])
  useEffect(() => {
    load().then(setRows)
  }, [load])

  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
  })
  useTanstackTextLayer(virtualizer, {
    containerRef: innerRef,
    getText: (i) => [rows[i].id, rows[i].customer, rows[i].note],
    rowHeight: ROW_HEIGHT,
    columns: COLUMNS,
    ariaHidden: true,
  })

  return (
    <div
      ref={scrollRef}
      className="orders"
      role="grid"
      aria-label="Orders"
      aria-rowcount={rows.length}
    >
      <div
        ref={innerRef}
        style={{ position: "relative", height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index]
          return (
            <div
              key={item.key}
              role="row"
              aria-rowindex={item.index + 1}
              aria-label={`Order ${item.index + 1}`}
              className={item.index % 2 ? "order odd" : "order"}
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <div role="gridcell" aria-label={row.id} />
              <div role="gridcell" aria-label={row.customer} />
              <div role="gridcell" aria-label={row.note} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
