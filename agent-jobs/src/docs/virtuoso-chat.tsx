import { useRef, useState } from "react"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"
import { useTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"

export function Chat({ messages }: { messages: string[] }) {
  const listRef = useRef<VirtuosoHandle>(null)
  const scrollRef = useRef<HTMLElement>(null)
  const containerRef = useRef<HTMLElement>(null)
  const starts = useRef<number[]>([])
  const sizes = useRef<number[]>([])
  const [, setIsReady] = useState(false)

  function readSizes() {
    listRef.current?.getState(({ ranges }) => {
      let top = 0
      for (const { startIndex, endIndex, size } of ranges) {
        const end = Math.min(endIndex, messages.length - 1)
        for (let i = startIndex; i <= end; i++) {
          starts.current[i] = top
          sizes.current[i] = size
          top += size
        }
      }
    })
  }

  function rowAt(offset: number) {
    let low = 0
    let high = starts.current.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts.current[middle] <= offset) low = middle
      else high = middle - 1
    }
    return low
  }

  function onReveal() {
    const scroller = scrollRef.current
    if (!scroller) return
    const onScroll = () => {
      clearTimeout(timeout)
      listRef.current?.scrollToIndex({
        index: rowAt(scroller.scrollTop + scroller.clientHeight / 2),
        align: "center",
      })
    }
    const timeout = setTimeout(
      () => scroller.removeEventListener("scroll", onScroll),
      500,
    )
    scroller.addEventListener("scroll", onScroll, { once: true })
  }

  const layer = useTextLayer({
    scrollRef,
    containerRef,
    count: messages.length,
    wrap: wrapText,
    getText: (i) => messages[i],
    getRowClass: () => "bubble message-text",
    getRowStart: (i) => starts.current[i] ?? 0,
    getRowSize: (i) => sizes.current[i] ?? 60,
    scrollToRow: (i) =>
      listRef.current?.scrollToIndex({ index: i, align: "center" }),
    onReveal,
  })

  function onHeightChange() {
    readSizes()
    if (!containerRef.current && scrollRef.current) {
      containerRef.current = scrollRef.current.querySelector<HTMLElement>(
        "[data-testid=virtuoso-item-list]",
      )
      setIsReady(true)
    }
    setTimeout(() => layer?.measure())
  }

  return (
    <Virtuoso
      ref={listRef}
      scrollerRef={(element) => {
        scrollRef.current = element as HTMLElement | null
      }}
      totalCount={messages.length}
      totalListHeightChanged={onHeightChange}
      itemContent={(i) => (
        <article className="message">
          <div className="bubble">
            <div className="message-text">{messages[i]}</div>
          </div>
        </article>
      )}
      style={{ height: 480 }}
    />
  )
}
