import React, { useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { useVirtualizer } from "@tanstack/react-virtual"
import { Virtualizer, type VirtualizerHandle } from "virtua"
import {
  List,
  type ListImperativeAPI,
  type RowComponentProps,
} from "react-window"
import type { TextLayer } from "find-layer"
import {
  useReactWindowTextLayer,
  useTanstackTextLayer,
  useTextLayer,
  useVirtuaTextLayer,
} from "../../../src/react/index.ts"
import {
  coreSizes,
  layerOptions,
  ROW,
  toStarts,
  type Edit,
  type Line,
  type ListProps,
  type Log,
} from "./shared.ts"

interface Props extends ListProps {
  onLayer: (layer: TextLayer | null) => void
}

function RowText({ line, isDrawn }: { line: Line; isDrawn: boolean }) {
  return (
    <div className="text" data-id={line.id} style={{ height: line.size }}>
      {isDrawn && line.text}
    </div>
  )
}

function Core({ mode, lines, host, onLayer }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const layer = useTextLayer({
    ...layerOptions(mode, () => lines),
    ...coreSizes(mode, () => lines),
    containerRef,
    scrollRef: { current: host },
    count: lines.length,
  })
  useLayoutEffect(() => onLayer(layer))
  return (
    <div
      ref={containerRef}
      id="track"
      style={{ height: toStarts(lines).at(-1) }}
    />
  )
}

function Tanstack({ mode, lines, host, onLayer }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => host,
    getItemKey: (i) => lines[i].id,
    estimateSize: () => ROW,
    overscan: 3,
  })
  const layer = useTanstackTextLayer(virtualizer, {
    ...layerOptions(mode, () => lines),
    containerRef,
  })
  useLayoutEffect(() => onLayer(layer))
  return (
    <div
      ref={containerRef}
      id="track"
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map(({ index, key, start }) => (
        <div
          key={key}
          ref={virtualizer.measureElement}
          data-index={index}
          style={{ position: "absolute", top: start, left: 0, right: 0 }}
        >
          <RowText line={lines[index]} isDrawn={mode === "wrap"} />
        </div>
      ))}
    </div>
  )
}

function Virtua({ mode, lines, host, onLayer }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<VirtualizerHandle>(null)
  const scrollRef = useRef(host)
  const layer = useVirtuaTextLayer({
    ...layerOptions(mode, () => lines),
    containerRef,
    handleRef,
    scrollRef,
    count: lines.length,
  })
  useLayoutEffect(() => onLayer(layer))
  return (
    <div ref={containerRef} id="track">
      <Virtualizer
        ref={handleRef}
        scrollRef={scrollRef}
        onResize={() => layer?.measure()}
      >
        {lines.map((line) => (
          <RowText key={line.id} line={line} isDrawn={mode === "wrap"} />
        ))}
      </Virtualizer>
    </div>
  )
}

function WindowRow({
  index,
  style,
  lines,
}: RowComponentProps<{ lines: Line[] }>) {
  return <div style={style} data-id={lines[index].id} />
}

function ReactWindow({ mode, lines, onLayer }: Props) {
  const listRef = useRef<ListImperativeAPI>(null)
  const rowHeight = mode === "fixed" ? ROW : (i: number) => lines[i].size
  const { getText } = layerOptions(mode, () => lines)
  const layer = useReactWindowTextLayer({
    listRef,
    count: lines.length,
    getText,
    rowHeight,
  })
  useLayoutEffect(() => onLayer(layer))
  return (
    <List
      listRef={listRef}
      rowComponent={WindowRow}
      rowCount={lines.length}
      rowHeight={rowHeight}
      rowProps={{ lines }}
      style={{ height: 200 }}
    />
  )
}

const lists: Record<string, React.ComponentType<Props>> = {
  core: Core,
  tanstack: Tanstack,
  virtua: Virtua,
  "react-window": ReactWindow,
}

export function mountLog(props: ListProps): Log {
  const root = createRoot(props.host)
  const List = lists[props.kind]
  let current: TextLayer | null = null
  let setLines!: (lines: Line[]) => void
  const edits: Edit[] = []

  function App() {
    const [lines, set] = useState(props.lines)
    useLayoutEffect(() => {
      setLines = set
    }, [])
    return (
      <List
        {...props}
        lines={lines}
        onLayer={(layer) => {
          current = layer
          if (layer) for (const edit of edits.splice(0)) edit(layer)
        }}
      />
    )
  }
  root.render(<App />)
  return {
    layer: () => current,
    change(lines, edit, order) {
      if (order === "layer") edit(current!)
      else edits.push(edit)
      setLines(lines)
    },
    destroy: () => root.unmount(),
  }
}
