// The test page's rows as a chat, so the Find scenarios run over wrapped rows
// of guessed heights. Each planted word sits in a message taller than the window.
import type { TextLayer } from "find-layer"
import { useLayoutEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { Chat, type Message, toNode } from "./chat.tsx"
import { sentence } from "./chat-data.ts"
import type { ListOptions, MountedList } from "./shared.ts"

type Row = NonNullable<ListOptions["rows"]>[number]

const planted = /mangotrio|kiwifruit|zebracrossing|papayaedge/
const cache = new WeakMap<Row, Message>()

function randomFrom(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647
}

function toMessage(row: Row): Message {
  let message = cache.get(row)
  if (!message) {
    const seed = Number(row.id.replace(/\D/g, "")) + 1
    const random = randomFrom(seed)
    const size = planted.test(row.note) ? 500 : 4 + (seed % 50)
    message = {
      id: row.id,
      author: seed % 3 ? "Sam" : "You",
      isMine: seed % 3 === 0,
      text: `**${row.id}** ${row.customer} ${sentence(size, random)}\n\n- ${row.note}\n- ${sentence(size >> 2, random)}`,
    }
    cache.set(row, message)
  }
  return message
}

export function mountList(
  _kind: string,
  host: HTMLElement,
  options: ListOptions,
) {
  const rows = options.rows!
  let redraw: () => void
  let layer: TextLayer
  let messages = rows.map(toMessage)
  let scrollTo: (index: number) => void

  function ChatList({ onReady }: { onReady: (layer: TextLayer) => void }) {
    const [current, setCurrent] = useState(messages)
    const ready = useRef(onReady)
    useLayoutEffect(() => {
      redraw = () => setCurrent(messages)
    }, [])
    return (
      <Chat
        messages={current}
        scrollElement={host}
        onReady={ready.current}
        onReveal={(row) =>
          options.onReveal?.({ row, groupStart: row ?? 0, groupCount: 1 })
        }
        onScroller={(scroll) => (scrollTo = scroll)}
      />
    )
  }

  function refresh() {
    messages = rows.map(toMessage)
    flushSync(() => redraw())
  }

  // Only text the layer shows counts: the app's own copy is hidden.
  function shownRow(index: number) {
    return document.getElementById(`text-${messages[index]?.id}`)
  }

  function isWordInView(index: number, word: string) {
    const row = shownRow(index)
    if (!row || row.closest("[hidden]")) return false
    const view = host.getBoundingClientRect()
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = (node as Text).data.toLowerCase().indexOf(word)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + word.length)
      const box = range.getBoundingClientRect()
      return box.top >= view.top && box.bottom <= view.bottom
    }
    return false
  }

  function rowsInView() {
    const view = host.getBoundingClientRect()
    return Array.from(host.querySelectorAll<HTMLElement>(".message"), (el) => {
      const { top, bottom } = el.getBoundingClientRect()
      return {
        row: Number(el.dataset.index),
        top: top - view.top - host.clientTop,
        bottom: bottom - view.top - host.clientTop,
      }
    })
  }

  host.classList.add("chat")
  return new Promise<MountedList>((resolve) => {
    const onReady = (next: TextLayer) => {
      layer = next
      resolve({
        scroller: host,
        layer,
        setCount: refresh,
        chat: {
          refresh,
          rowsInView,
          isWordInView,
          scrollToRow: (index) => scrollTo(index),
          getText: (index) => toNode(messages[index].text).textContent ?? "",
        },
      })
    }
    // Firefox stops looking for a text link's words once the page has loaded,
    // and this bundle arrives just before that.
    flushSync(() => createRoot(host).render(<ChatList onReady={onReady} />))
  })
}
