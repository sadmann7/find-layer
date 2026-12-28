import { useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import {
  List,
  useDynamicRowHeight,
  type ListImperativeAPI,
  type RowComponentProps,
} from "react-window"
import type { TextLayer } from "find-layer"
import { useReactWindowTextLayer } from "../../src/react/index.ts"
import { wrapText } from "../../src/wrap/index.ts"

export interface Row {
  id: number
  text: string
}

declare global {
  interface Window {
    measured: {
      layer: TextLayer | null
      renderCount: number
      rows: Row[]
      scrollToRow(index: number): void
      setRows(rows: Row[]): void
      setWidth(width: number): void
    }
  }
}

const COUNT = 5000
const MATCHES = [7, 2500, 2503, 4990]
const isWrapped = location.search.startsWith("?wrap")
const hasBorder = location.search === "?wrap&border"

const initialRows = Array.from({ length: COUNT }, (_, id) => ({
  id,
  text: `Message ${id}${MATCHES.includes(id) ? " marigold" : ""} ${"and more words ".repeat((id * 7) % 23)}`,
}))

function MessageRow({
  ariaAttributes,
  index,
  rows,
  style,
}: RowComponentProps<{ rows: Row[] }>) {
  const { id, text } = rows[index]
  return (
    <div {...ariaAttributes} style={style} data-index={index} data-id={id}>
      {isWrapped ? (
        <div
          className="message"
          style={{ borderBottom: hasBorder ? "1px solid" : undefined }}
        >
          <span style={{ visibility: "hidden" }}>{text}</span>
        </div>
      ) : (
        <div style={{ height: 24 + ((id * 37) % 90) }} />
      )}
    </div>
  )
}

function Messages() {
  const [rows, setRows] = useState(initialRows)
  const [width, setWidth] = useState(600)
  const listRef = useRef<ListImperativeAPI>(null)
  const rowHeight = useDynamicRowHeight({ defaultRowHeight: 50 })
  const layer = useReactWindowTextLayer({
    listRef,
    count: rows.length,
    rowHeight,
    getText: (i) => rows[i].text,
    getRowClass: () => "message",
    wrap: isWrapped ? wrapText : undefined,
  })
  useLayoutEffect(() => {
    window.measured = {
      layer,
      renderCount: (window.measured?.renderCount ?? 0) + 1,
      rows,
      scrollToRow: (index) => listRef.current!.scrollToRow({ index }),
      setRows: (next) => flushSync(() => setRows(next)),
      setWidth: (next) => flushSync(() => setWidth(next)),
    }
  })
  return (
    <List
      listRef={listRef}
      rowComponent={MessageRow}
      rowCount={rows.length}
      rowHeight={rowHeight}
      rowKey={(index, { rows }) => rows[index].id}
      rowProps={{ rows }}
      style={{ height: 600, width, overflowAnchor: "none" }}
    />
  )
}

createRoot(document.getElementById("root")!).render(<Messages />)
